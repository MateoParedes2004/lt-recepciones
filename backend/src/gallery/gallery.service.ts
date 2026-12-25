import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isRealImage } from '../common/verify-image';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { CreateGalleryDto } from './dto/create-gallery.dto';
import { UpdateGalleryDto } from './dto/update-gallery.dto';

// Cada evento viaja con sus fotos extra, en el orden en que se subieron. La
// lista tiene una sola entrada por evento: las extra nunca se suman a la grilla.
const WITH_PHOTOS = {
  photos: { select: { id: true, imageUrl: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.GalleryImageInclude;

@Injectable()
export class GalleryService {
  constructor(
    private prisma: PrismaService,
    private cloudinaryService: CloudinaryService,
  ) {}

  async findAll(isAdmin = false) {
    return this.prisma.galleryImage.findMany({
      where: isAdmin ? {} : { isVisible: true },
      include: WITH_PHOTOS,
      // El id desempata las fotos que se guardaron juntas.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  // Varias fotos juntas pueden ser un solo evento (sameEvent) o uno por foto.
  async create(files: Array<Express.Multer.File>, dto: CreateGalleryDto) {
    const data = {
      title: dto.title || 'Evento LT Recepciones',
      eventType: dto.eventType,
    };

    return this.uploadThen(files, async (urls) => {
      if (dto.sameEvent === 'true') {
        const [cover, ...others] = urls;
        const event = await this.prisma.galleryImage.create({
          data: {
            ...data,
            imageUrl: cover,
            photos: { create: others.map((imageUrl) => ({ imageUrl })) },
          },
          include: WITH_PHOTOS,
        });
        return [event];
      }

      return this.prisma.$transaction(
        urls.map((imageUrl) =>
          this.prisma.galleryImage.create({
            data: { ...data, imageUrl },
            include: WITH_PHOTOS,
          }),
        ),
      );
    });
  }

  // Corrige el título, la descripción o el tipo de un evento ya subido.
  async update(id: number, data: UpdateGalleryDto) {
    return this.prisma.galleryImage.update({
      where: { id },
      data,
      include: WITH_PHOTOS,
    });
  }

  async toggleVisibility(id: number) {
    const image = await this.findOrFail(id);
    return this.prisma.galleryImage.update({
      where: { id },
      data: { isVisible: !image.isVisible },
      include: WITH_PHOTOS,
    });
  }

  async remove(id: number) {
    // Las fotos extra se borran en cascada con el evento: el include las trae
    // para poder liberar también sus archivos.
    const deleted = await this.prisma.galleryImage.delete({
      where: { id },
      include: WITH_PHOTOS,
    });
    // Recién después de borrar el registro, liberamos los archivos en Cloudinary.
    await this.deleteFiles([
      deleted.imageUrl,
      ...deleted.photos.map((photo) => photo.imageUrl),
    ]);
    return deleted;
  }

  // Suma fotos a un evento que ya existe.
  async addPhotos(id: number, files: Array<Express.Multer.File>) {
    await this.findOrFail(id);
    return this.uploadThen(files, (urls) =>
      this.prisma.galleryImage.update({
        where: { id },
        data: { photos: { create: urls.map((imageUrl) => ({ imageUrl })) } },
        include: WITH_PHOTOS,
      }),
    );
  }

  async removePhoto(id: number, photoId: number) {
    const photo = await this.prisma.galleryPhoto.delete({
      where: { id: photoId, galleryImageId: id },
    });
    await this.deleteFiles([photo.imageUrl]);
    return photo;
  }

  // La foto elegida pasa a ser la portada y la portada anterior queda en su lugar.
  async setCover(id: number, photoId: number) {
    return this.prisma.$transaction(async (tx) => {
      // Los cambios de portada de un evento van de a uno: dos a la vez leerían
      // la misma portada, y una foto quedaría repetida y otra perdida.
      await tx.$queryRaw`SELECT "id" FROM "GalleryImage" WHERE "id" = ${id} FOR UPDATE`;
      const photo = await tx.galleryPhoto.findFirst({
        where: { id: photoId, galleryImageId: id },
        include: { galleryImage: true },
      });
      if (!photo)
        throw new NotFoundException(
          `La foto ${photoId} no existe en el evento ${id}.`,
        );

      await tx.galleryPhoto.update({
        where: { id: photoId },
        data: { imageUrl: photo.galleryImage.imageUrl },
      });
      return tx.galleryImage.update({
        where: { id },
        data: { imageUrl: photo.imageUrl },
        include: WITH_PHOTOS,
      });
    });
  }

  private async findOrFail(id: number) {
    const image = await this.prisma.galleryImage.findUnique({ where: { id } });
    if (!image)
      throw new NotFoundException(`La imagen con ID ${id} no existe.`);
    return image;
  }

  /**
   * Sube las fotos y después guarda en la base con `save`. Todo o nada: si una
   * foto o el guardado fallan, se borran los archivos que ya habían subido, así
   * la galería nunca queda con la mitad de un lote ni Cloudinary con huérfanos.
   */
  private async uploadThen<T>(
    files: Array<Express.Multer.File>,
    save: (urls: string[]) => Promise<T>,
  ): Promise<T> {
    if (!files || files.length === 0)
      throw new BadRequestException('Debes subir al menos una imagen');

    // El filtro de multer solo mira el Content-Type declarado (spoofable); acá
    // ya tenemos el buffer completo, así que confirmamos el contenido real de
    // TODAS las fotos antes de subir ninguna.
    for (const file of files) {
      if (!isRealImage(file.buffer)) {
        throw new BadRequestException(
          `"${file.originalname}" no es una imagen válida.`,
        );
      }
    }

    const urls: string[] = [];
    try {
      for (const file of files) {
        const { secure_url } = await this.cloudinaryService.uploadImage(
          file,
          'lt_recepciones/gallery',
        );
        urls.push(secure_url);
      }
      return await save(urls);
    } catch (error) {
      await this.deleteFiles(urls);
      throw error;
    }
  }

  private async deleteFiles(urls: string[]) {
    for (const url of urls) await this.cloudinaryService.deleteByUrl(url);
  }
}
