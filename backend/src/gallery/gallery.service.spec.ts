import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { CloudinaryService } from '../cloudinary/cloudinary.service';
import type { PrismaService } from '../prisma/prisma.service';
import { GalleryService } from './gallery.service';
import { CreateGalleryDto } from './dto/create-gallery.dto';
import { UpdateGalleryDto } from './dto/update-gallery.dto';

const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const file = (name: string, bytes = JPEG) =>
  ({ originalname: name, buffer: Buffer.from(bytes) }) as Express.Multer.File;
const url = (name: string) => `https://nube/${name}`;

const setup = () => {
  const table = () => ({
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn((args: { data: object }) => Promise.resolve(args.data)),
    update: jest.fn(),
    delete: jest.fn(),
  });
  const tables = {
    galleryImage: table(),
    galleryPhoto: table(),
    $queryRaw: jest.fn(),
  };
  const prisma = {
    ...tables,
    $transaction: jest.fn((work: unknown) =>
      typeof work === 'function'
        ? (work as (tx: unknown) => unknown)(tables)
        : Promise.all(work as Promise<unknown>[]),
    ),
  };
  // Nube simulada: "a.jpg" queda en "https://nube/a.jpg" y "falla.jpg" no sube.
  const cloud = {
    uploadImage: jest.fn(({ originalname }: Express.Multer.File) =>
      originalname === 'falla.jpg'
        ? Promise.reject(new Error('sin conexión'))
        : Promise.resolve({ secure_url: url(originalname) }),
    ),
    deleteByUrl: jest.fn(),
  };
  const service = new GalleryService(
    prisma as unknown as PrismaService,
    cloud as unknown as CloudinaryService,
  );
  return { prisma, cloud, service };
};

describe('GalleryService: subir fotos', () => {
  it('del mismo evento: una sola entrada, la primera es la portada', async () => {
    const { prisma, service } = setup();
    const saved = await service.create(
      [file('a.jpg'), file('b.jpg'), file('c.jpg')],
      { title: 'Boda', sameEvent: 'true' },
    );
    expect(saved).toHaveLength(1);
    expect(prisma.galleryImage.create).toHaveBeenCalledTimes(1);
    expect(saved[0]).toMatchObject({
      title: 'Boda',
      imageUrl: url('a.jpg'),
      photos: {
        create: [{ imageUrl: url('b.jpg') }, { imageUrl: url('c.jpg') }],
      },
    });
  });

  it('sin indicar nada: una entrada por foto, como siempre', async () => {
    const { prisma, service } = setup();
    const saved = await service.create([file('a.jpg'), file('b.jpg')], {});
    expect(saved.map((image) => image.imageUrl)).toEqual([
      url('a.jpg'),
      url('b.jpg'),
    ]);
    expect(saved[0]).toMatchObject({ title: 'Evento LT Recepciones' });
    expect(saved[0]).not.toHaveProperty('photos');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('un archivo que no es imagen: no se sube ninguno', async () => {
    const { prisma, cloud, service } = setup();
    await expect(
      service.create([file('a.jpg'), file('virus.jpg', [1, 2, 3, 4])], {}),
    ).rejects.toThrow('"virus.jpg" no es una imagen válida.');
    expect(cloud.uploadImage).not.toHaveBeenCalled();
    expect(prisma.galleryImage.create).not.toHaveBeenCalled();
  });

  it('si una foto no sube, borra las anteriores y no guarda nada', async () => {
    const { prisma, cloud, service } = setup();
    await expect(
      service.create([file('a.jpg'), file('falla.jpg'), file('c.jpg')], {
        sameEvent: 'true',
      }),
    ).rejects.toThrow('sin conexión');
    expect(cloud.deleteByUrl.mock.calls).toEqual([[url('a.jpg')]]);
    expect(prisma.galleryImage.create).not.toHaveBeenCalled();
  });

  it('si la base no guarda, borra todos los archivos subidos', async () => {
    const { prisma, cloud, service } = setup();
    prisma.galleryImage.findUnique.mockResolvedValue({ id: 5 });
    prisma.galleryImage.update.mockRejectedValue(new Error('base caída'));
    await expect(
      service.addPhotos(5, [file('a.jpg'), file('b.jpg')]),
    ).rejects.toThrow('base caída');
    expect(cloud.deleteByUrl.mock.calls).toEqual([
      [url('a.jpg')],
      [url('b.jpg')],
    ]);
  });

  it('agregar fotos a un evento que no existe: 404 sin subir nada', async () => {
    const { prisma, cloud, service } = setup();
    prisma.galleryImage.findUnique.mockResolvedValue(null);
    await expect(service.addPhotos(99, [file('a.jpg')])).rejects.toMatchObject({
      status: 404,
    });
    expect(cloud.uploadImage).not.toHaveBeenCalled();
  });
});

describe('GalleryService: fotos de un evento', () => {
  it('borrar el evento libera la portada y todas sus fotos', async () => {
    const { prisma, cloud, service } = setup();
    prisma.galleryImage.delete.mockResolvedValue({
      imageUrl: url('tapa.jpg'),
      photos: [{ imageUrl: url('b.jpg') }, { imageUrl: url('c.jpg') }],
    });
    await service.remove(5);
    expect(cloud.deleteByUrl.mock.calls).toEqual([
      [url('tapa.jpg')],
      [url('b.jpg')],
      [url('c.jpg')],
    ]);
  });

  it('borrar una foto exige que sea de ese evento', async () => {
    const { prisma, cloud, service } = setup();
    prisma.galleryPhoto.delete.mockResolvedValue({ imageUrl: url('b.jpg') });
    await service.removePhoto(5, 8);
    expect(prisma.galleryPhoto.delete).toHaveBeenCalledWith({
      where: { id: 8, galleryImageId: 5 },
    });
    expect(cloud.deleteByUrl.mock.calls).toEqual([[url('b.jpg')]]);
  });

  it('usar de portada traba el evento e intercambia las dos fotos', async () => {
    const { prisma, service } = setup();
    prisma.galleryPhoto.findFirst.mockResolvedValue({
      imageUrl: url('b.jpg'),
      galleryImage: { imageUrl: url('tapa.jpg') },
    });
    await service.setCover(5, 8);
    expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.galleryPhoto.findFirst.mock.invocationCallOrder[0],
    );
    expect(prisma.galleryPhoto.update).toHaveBeenCalledWith({
      where: { id: 8 },
      data: { imageUrl: url('tapa.jpg') },
    });
    expect(prisma.galleryImage.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 5 },
        data: { imageUrl: url('b.jpg') },
      }),
    );
  });

  it('usar de portada una foto de otro evento: 404 sin tocar nada', async () => {
    const { prisma, service } = setup();
    prisma.galleryPhoto.findFirst.mockResolvedValue(null);
    await expect(service.setCover(5, 8)).rejects.toMatchObject({ status: 404 });
    expect(prisma.galleryPhoto.update).not.toHaveBeenCalled();
    expect(prisma.galleryImage.update).not.toHaveBeenCalled();
  });
});

describe('Datos de la galería', () => {
  const check = <T extends object>(dto: new () => T, body: object) => {
    const value = plainToInstance(dto, body);
    return {
      value,
      invalid: validateSync(value).map((error) => error.property),
    };
  };

  it('sameEvent solo acepta "true" o "false"', () => {
    const invalid = (sameEvent: string) =>
      check(CreateGalleryDto, { sameEvent }).invalid;
    expect(invalid('true')).toEqual([]);
    expect(invalid('false')).toEqual([]);
    expect(invalid('1')).toEqual(['sameEvent']);
  });

  it('la descripción se limpia, y vacía pasa a null', () => {
    const description = (text: string) =>
      check(UpdateGalleryDto, { description: text });
    expect(description('  Copas\n violetas  ').value.description).toBe(
      'Copas violetas',
    );
    expect(description('   ').value.description).toBeNull();
    expect(description('   ').invalid).toEqual([]);
    expect(description('a'.repeat(501)).invalid).toEqual(['description']);
  });

  it('el tipo se puede sacar (null) pero no inventar', () => {
    expect(check(UpdateGalleryDto, { eventType: null }).invalid).toEqual([]);
    expect(check(UpdateGalleryDto, { eventType: 'Bautismo' }).invalid).toEqual([
      'eventType',
    ]);
  });
});
