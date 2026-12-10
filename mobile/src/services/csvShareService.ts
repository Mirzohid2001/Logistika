import { Share } from 'react-native';

/**
 * Hands a CSV built on the device to the system share sheet (mail, Telegram,
 * Files/Drive…). No file-system module is bundled, so the CSV travels as text;
 * the title carries the suggested file name.
 */
export async function shareCsv(params: { csv: string; fileName: string }): Promise<boolean> {
  const result = await Share.share(
    { title: params.fileName, message: params.csv },
    { subject: params.fileName, dialogTitle: params.fileName },
  );
  return result.action !== Share.dismissedAction;
}
