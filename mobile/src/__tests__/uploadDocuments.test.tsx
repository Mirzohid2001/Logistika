import React from 'react';
import { Alert, Image, TouchableOpacity } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { Button } from '../components/Button';
import UploadDocumentsScreen from '../screens/UploadDocumentsScreen';

const mockLaunchImageLibrary = jest.fn();
const mockPostFormData = jest.fn();
const mockUpdateUser = jest.fn();
const originalFormData = global.FormData;
let mockExistingPhotos: string[];
let mockVerificationStatus: string;

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));
jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: (...args: unknown[]) => mockLaunchImageLibrary(...args),
}));
jest.mock('../components/AppHeader', () => ({ AppHeader: () => null }));
jest.mock('../components/Button', () => ({ Button: () => null }));
jest.mock('../components/Card', () => ({
  Card: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../components/DriverVerificationBanner', () => ({ DriverVerificationBanner: () => null }));
jest.mock('../components/ScreenBackground', () => ({
  ScreenBackground: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { document_photos: mockExistingPhotos, verification_status: mockVerificationStatus },
    updateUser: mockUpdateUser,
  }),
}));
jest.mock('../hooks/useTranslation', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../services/api', () => ({
  apiService: { postFormData: (...args: unknown[]) => mockPostFormData(...args) },
  getMediaUrl: (uri: string) => uri,
}));
jest.mock('../services/deviceService', () => ({ deviceService: {} }));
jest.mock('../theme/useAppTheme', () => ({ useAppTheme: () => ({ colors: {} }) }));

describe('driver document photos', () => {
  let screen: TestRenderer.ReactTestRenderer;

  const button = (title: string) =>
    screen.root.findAllByType(Button).find(element => element.props.title === title)!;
  const pick = async (...assets: Array<{ uri: string; type?: string; fileSize?: number }>) => {
    mockLaunchImageLibrary.mockResolvedValueOnce({ assets });
    await act(async () => button('uploadDocuments.addDocument').props.onPress());
  };
  const previewUris = (): string[] =>
    screen.root.findAllByType(Image).map(element => element.props.source.uri);

  beforeEach(() => {
    mockExistingPhotos = [];
    mockVerificationStatus = 'not_submitted';
    mockLaunchImageLibrary.mockReset();
    mockPostFormData.mockReset();
    mockUpdateUser.mockReset();
    global.FormData = require('react-native/Libraries/Network/FormData');
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => screen.unmount());
    global.FormData = originalFormData;
    jest.restoreAllMocks();
  });

  it('appends separate picker results, removes a photo, and sends the remainder together', async () => {
    act(() => { screen = TestRenderer.create(<UploadDocumentsScreen />); });
    await pick({ uri: 'file:///first.jpg', type: 'image/jpeg' });
    await pick({ uri: 'file:///second.png', type: 'image/png' }, { uri: 'file:///third.jpg', type: 'image/jpg' });
    expect(previewUris()).toEqual(['file:///first.jpg', 'file:///second.png', 'file:///third.jpg']);
    expect(mockLaunchImageLibrary).toHaveBeenNthCalledWith(1, expect.objectContaining({ selectionLimit: 5 }));
    expect(mockLaunchImageLibrary).toHaveBeenNthCalledWith(2, expect.objectContaining({ selectionLimit: 4 }));

    act(() => screen.root.findAllByType(TouchableOpacity)[1].props.onPress());
    expect(previewUris()).toEqual(['file:///first.jpg', 'file:///third.jpg']);
    const updatedUser = { document_photos: ['/media/first.jpg', '/media/third.jpg'] };
    mockPostFormData.mockResolvedValueOnce(updatedUser);

    await act(async () => {
      const submit = button('uploadDocuments.submit').props.onPress;
      submit();
      submit();
    });
    expect(mockPostFormData).toHaveBeenCalledTimes(1);
    const [path, body] = mockPostFormData.mock.calls[0];
    expect(path).toBe('/auth/upload-documents/');
    expect(body.getParts()).toMatchObject([
      { fieldName: 'document_photos', uri: 'file:///first.jpg', type: 'image/jpeg' },
      { fieldName: 'document_photos', uri: 'file:///third.jpg', type: 'image/jpg' },
    ]);
    expect(mockUpdateUser).toHaveBeenCalledWith(updatedUser);
    expect(button('uploadDocuments.submit').props.disabled).toBe(true);
  });

  it('keeps usable selections, caps picker overflow at remaining account capacity, and retains a failed upload', async () => {
    mockExistingPhotos = Array.from({ length: 9 }, (_, index) => `/media/existing-${index}.jpg`);
    act(() => { screen = TestRenderer.create(<UploadDocumentsScreen />); });
    await pick(
      { uri: 'file:///too-large.jpg', fileSize: 10 * 1024 * 1024 + 1 },
      { uri: 'file:///unsupported.gif', type: 'image/gif' },
      { uri: 'file:///valid.jpg' },
      { uri: 'file:///overflow.jpg' },
    );
    expect(mockLaunchImageLibrary).toHaveBeenCalledWith(expect.objectContaining({ selectionLimit: 1 }));
    expect(previewUris()).toEqual([...mockExistingPhotos, 'file:///valid.jpg']);
    expect(button('uploadDocuments.addDocument').props.disabled).toBe(true);
    expect(Alert.alert).toHaveBeenCalledWith('common.error', [
      'uploadDocuments.photoTooLarge',
      'uploadDocuments.unsupportedPhoto',
      'uploadDocuments.selectionLimit',
    ].join('\n'));

    mockPostFormData.mockRejectedValueOnce({ response: { data: { error: 'Upload rejected' } } });
    await act(async () => button('uploadDocuments.submit').props.onPress());
    expect(Alert.alert).toHaveBeenLastCalledWith('common.error', 'Upload rejected');
    expect(previewUris()).toEqual([...mockExistingPhotos, 'file:///valid.jpg']);
    expect(button('uploadDocuments.submit').props.disabled).toBe(false);
  });

  it('offers five replacement photos even when the rejected set already contains ten', async () => {
    mockVerificationStatus = 'rejected';
    mockExistingPhotos = Array.from({ length: 10 }, (_, index) => `/media/rejected-${index}.jpg`);
    act(() => { screen = TestRenderer.create(<UploadDocumentsScreen />); });
    expect(button('uploadDocuments.addDocument').props.disabled).toBe(false);

    const replacements = Array.from({ length: 5 }, (_, index) => ({ uri: `file:///replacement-${index}.jpg` }));
    await pick(...replacements);
    expect(mockLaunchImageLibrary).toHaveBeenCalledWith(expect.objectContaining({ selectionLimit: 5 }));
    expect(button('uploadDocuments.submit').props.disabled).toBe(false);
    mockPostFormData.mockResolvedValueOnce({ verification_status: 'pending' });
    await act(async () => button('uploadDocuments.submit').props.onPress());

    expect(mockPostFormData.mock.calls[0][1].getParts().map(({ uri }: { uri: string }) => uri))
      .toEqual(replacements.map(({ uri }) => uri));
  });
});
