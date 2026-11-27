"""P1-06 / P1-07: compose passes integrations; secrets and DB ports stay locked down."""

from pathlib import Path
import subprocess
import unittest

import yaml

from config.settings import validate_runtime_secrets


REPO_ROOT = Path(__file__).resolve().parents[2]  # repository root (…/Logistika)
COMPOSE_FILE = REPO_ROOT / 'docker-compose.yml'


class RuntimeSecretValidationTests(unittest.TestCase):
    def test_debug_allows_weak_secrets(self):
        validate_runtime_secrets(debug=True, secret_key='django-insecure', postgres_password='postgres')

    def test_production_rejects_placeholder_secret(self):
        with self.assertRaises(ValueError):
            validate_runtime_secrets(
                debug=False,
                secret_key='change-me-in-production-but-still-placeholder-xxxx',
                postgres_password='strong-db-password-here',
            )

    def test_production_rejects_default_postgres_password(self):
        with self.assertRaises(ValueError):
            validate_runtime_secrets(
                debug=False,
                secret_key='a' * 48,
                postgres_password='postgres',
            )

    def test_production_accepts_strong_pair(self):
        validate_runtime_secrets(
            debug=False,
            secret_key='a' * 48,
            postgres_password='unique-db-password-9f3a',
        )


class ComposeSecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        if not COMPOSE_FILE.exists():
            raise unittest.SkipTest(f'compose file missing: {COMPOSE_FILE}')
        with COMPOSE_FILE.open(encoding='utf-8') as fh:
            cls.compose = yaml.safe_load(fh)

    def test_db_and_redis_are_not_published(self):
        for name in ('db', 'redis'):
            ports = (self.compose.get('services') or {}).get(name, {}).get('ports')
            self.assertFalse(ports, f'{name} must not publish host ports by default')

    def test_web_receives_payment_and_fcm_env(self):
        env = (self.compose.get('services') or {}).get('web', {}).get('environment') or {}
        required = [
            'ALLOWED_HOSTS',
            'CLICK_MERCHANT_ID',
            'CLICK_SERVICE_ID',
            'CLICK_SECRET_KEY',
            'PAYME_MERCHANT_ID',
            'PAYME_KEY',
            'PAYME_SECRET_KEY',
            'UZUM_MERCHANT_ID',
            'UZUM_SECRET_KEY',
            'FCM_SERVER_KEY',
            'SECRET_KEY',
            'POSTGRES_PASSWORD',
        ]
        for key in required:
            self.assertIn(key, env, f'web environment missing {key}')
            self.assertNotIn(
                'compose-development-only-secret',
                str(env.get(key)),
                f'{key} must not use the old weak compose default',
            )

    def test_celery_shares_integration_env(self):
        web_env = (self.compose.get('services') or {}).get('web', {}).get('environment') or {}
        celery_env = (self.compose.get('services') or {}).get('celery', {}).get('environment') or {}
        for key in ('FCM_SERVER_KEY', 'CLICK_SECRET_KEY', 'PAYME_SECRET_KEY', 'ALLOWED_HOSTS'):
            self.assertIn(key, celery_env)
            self.assertEqual(celery_env[key], web_env[key])

    def _docker_compose_available(self) -> bool:
        try:
            result = subprocess.run(
                ['docker', 'compose', 'version'],
                capture_output=True,
                text=True,
            )
        except FileNotFoundError:
            return False
        return result.returncode == 0

    def test_compose_config_requires_secrets(self):
        if not self._docker_compose_available():
            self.skipTest('docker compose not available')
        result = subprocess.run(
            ['docker', 'compose', '-f', str(COMPOSE_FILE), 'config'],
            capture_output=True,
            text=True,
            cwd=str(COMPOSE_FILE.parent),
            env={
                'PATH': __import__('os').environ.get('PATH', ''),
                'HOME': __import__('os').environ.get('HOME', ''),
            },
        )
        self.assertNotEqual(result.returncode, 0)
        combined = (result.stderr or '') + (result.stdout or '')
        self.assertTrue(
            'SECRET_KEY' in combined or 'POSTGRES_PASSWORD' in combined or 'POSTGRES_USER' in combined,
            combined,
        )

    def test_compose_config_passes_with_required_env(self):
        if not self._docker_compose_available():
            self.skipTest('docker compose not available')
        env = {
            'PATH': __import__('os').environ.get('PATH', ''),
            'HOME': __import__('os').environ.get('HOME', ''),
            'SECRET_KEY': 'compose-test-secret-key-with-enough-entropy-zzzz',
            'POSTGRES_USER': 'logistika',
            'POSTGRES_PASSWORD': 'compose-test-db-password-9f3a',
            'ALLOWED_HOSTS': 'api.example.test',
            'CLICK_SECRET_KEY': 'click-test',
            'PAYME_SECRET_KEY': 'payme-test',
            'UZUM_SECRET_KEY': 'uzum-test',
            'FCM_SERVER_KEY': 'fcm-test',
        }
        result = subprocess.run(
            ['docker', 'compose', '-f', str(COMPOSE_FILE), 'config'],
            capture_output=True,
            text=True,
            cwd=str(COMPOSE_FILE.parent),
            env=env,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        rendered = yaml.safe_load(result.stdout)
        web_env = rendered['services']['web']['environment']
        self.assertEqual(web_env['CLICK_SECRET_KEY'], 'click-test')
        self.assertEqual(web_env['PAYME_SECRET_KEY'], 'payme-test')
        self.assertEqual(web_env['UZUM_SECRET_KEY'], 'uzum-test')
        self.assertEqual(web_env['FCM_SERVER_KEY'], 'fcm-test')
        self.assertEqual(web_env['ALLOWED_HOSTS'], 'api.example.test')
        self.assertNotIn('ports', rendered['services']['db'])
        self.assertNotIn('ports', rendered['services']['redis'])
