import { PassThrough } from 'node:stream';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryService } from './cloudinary.service';

jest.mock('cloudinary', () => ({
  v2: { uploader: { upload_stream: jest.fn() } },
}));
const uploadStream = cloudinary.uploader.upload_stream as unknown as jest.Mock;

const photo = {
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
} as Express.Multer.File;

/** Cloudinary responde esto a la próxima subida. */
const answer = (error?: object, result?: object) =>
  uploadStream.mockImplementationOnce(
    (_options: object, done: (error?: object, result?: object) => void) => {
      done(error, result);
      return new PassThrough().resume();
    },
  );

describe('CloudinaryService.uploadImage', () => {
  const service = new CloudinaryService();

  it('guarda en la carpeta pedida, y si no se dice cuál, en la de productos', async () => {
    answer(undefined, { secure_url: 'https://nube/a.jpg' });
    answer(undefined, { secure_url: 'https://nube/b.jpg' });
    await service.uploadImage(photo, 'lt_recepciones/gallery');
    await service.uploadImage(photo);
    const anything = expect.any(Function) as unknown;
    expect(uploadStream.mock.calls).toEqual([
      [{ folder: 'lt_recepciones/gallery' }, anything],
      [{ folder: 'lt-recepciones' }, anything],
    ]);
  });

  it('si Cloudinary rechaza la foto, el error dice el motivo', async () => {
    answer({ message: 'Invalid Signature', http_code: 401 });
    // toThrow con texto exige un Error de verdad: un objeto suelto no pasa.
    await expect(service.uploadImage(photo)).rejects.toThrow(
      'Invalid Signature',
    );
  });
});
