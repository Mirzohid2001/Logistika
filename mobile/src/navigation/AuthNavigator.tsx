import React from 'react';
import {createStackNavigator} from '@react-navigation/stack';
import LoginScreen from '../screens/auth/LoginScreen';
import RegisterScreen from '../screens/auth/RegisterScreen';
import ForgotPasswordScreen from '../screens/auth/ForgotPasswordScreen';
import DeleteAccountStatusScreen from '../screens/auth/DeleteAccountStatusScreen';
import TelegramAuthScreen from '../screens/auth/TelegramAuthScreen';
import { stackScreenOptions } from '../utils/navigationHelpers';

import { TELEGRAM_MOBILE_AUTH_ENABLED } from '../config/auth';

const Stack = createStackNavigator();

const AuthNavigator = () => {
  return (
    <Stack.Navigator screenOptions={({ navigation }) => stackScreenOptions(navigation)}>
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen name="DeleteAccountStatus" component={DeleteAccountStatusScreen} />
      {TELEGRAM_MOBILE_AUTH_ENABLED && (
        <Stack.Screen name="TelegramAuth" component={TelegramAuthScreen} options={{ headerShown: false }} />
      )}
    </Stack.Navigator>
  );
};

export default AuthNavigator;

