import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { AvailabilityService } from '../availability/availability.service';
import { formatDayIndex } from '../common/timezone';
import type { CreateProductDto } from './dto/create-product.dto';
import type { UpdateProductDto } from './dto/update-product.dto';

// Lo que arma el controlador antes de llamar al servicio: el DTO validado
// (ya con los números convertidos por @Type(() => Number), no texto) más la
// URL de la foto, que no es parte del formulario — sale de subirla a
// Cloudinary aparte. Tiparlo así (en vez de "any") hace que TypeScript avise
// si el controlador deja de mandar algo que el servicio necesita.
interface CreateProductInput extends CreateProductDto {
  imageUrl: string | null;
}
interface UpdateProductInput extends UpdateProductDto {
  imageUrl?: string;
}

@Injectable()
export class ProductsService {
  constructor(
    private prisma: PrismaService,
    private cloudinaryService: CloudinaryService,
    private availability: AvailabilityService,
  ) {}

  async createProduct(data: CreateProductInput) {
    return this.prisma.product.create({
      data: {
        name: data.name,
        description: data.description,
        imageUrl: data.imageUrl,
        pricePerDay: data.pricePerDay,
        categoryId: data.categoryId,
        totalStock: data.totalStock ?? 0,
        isUnavailable: data.isUnavailable ?? false,
      },
    });
  }

  // page/limit son opcionales: sin ellos se devuelve el catálogo completo
  // (lo necesitan el catálogo público y el selector de productos del admin).
  // Con ellos, se pagina — útil si el listado admin crece mucho.
  // Los productos archivados (ver deleteProduct) nunca aparecen acá.
  async getAllProducts(page?: number, limit?: number) {
    const pagination: { skip?: number; take?: number } = limit
      ? {
          skip: ((page ?? 1) - 1) * Math.min(limit, 100),
          take: Math.min(limit, 100),
        }
      : {};

    const products = await this.prisma.product.findMany({
      where: { isArchived: false },
      include: {
        category: true,
      },
      orderBy: {
        id: 'desc',
      },
      ...pagination,
    });
    // totalStock = inventario físico; availableStock = libres hoy (se calcula, no se guarda).
    return this.availability.withAvailability(products);
  }

  // Solo para el panel admin: los productos dados de baja, para poder verlos y restaurarlos.
  async getArchivedProducts() {
    const products = await this.prisma.product.findMany({
      where: { isArchived: true },
      include: { category: true },
      orderBy: { name: 'asc' },
    });
    return this.availability.withAvailability(products);
  }

  async restoreProduct(id: number) {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (!product || !product.isArchived) {
      throw new NotFoundException(
        `No hay ningún producto dado de baja con ID ${id}.`,
      );
    }
    const restored = await this.prisma.product.update({
      where: { id },
      data: { isArchived: false },
      include: { category: true },
    });
    return (await this.availability.withAvailability([restored]))[0];
  }

  async getProductById(id: number) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { category: true },
    });
    if (!product || product.isArchived)
      throw new NotFoundException(`El producto con ID ${id} no existe.`);
    return (await this.availability.withAvailability([product]))[0];
  }

  // 👇 TAMBIÉN BLINDAMOS LA ACTUALIZACIÓN
  async updateProduct(id: number, data: UpdateProductInput) {
    // Creamos un objeto limpio solo con los datos que queremos tocar. Los
    // campos vienen ya convertidos a número por el DTO (@Type(() => Number)),
    // así que alcanza con revisar undefined — no hace falta volver a convertir.
    // "Unchecked" porque categoryId se guarda como el escalar directo (igual
    // que ya hacía este código), no como category: { connect: { id } }.
    const dataToUpdate: Prisma.ProductUncheckedUpdateManyInput = {
      name: data.name,
      description: data.description,
      imageUrl: data.imageUrl,
      isUnavailable: data.isUnavailable ?? undefined,
    };

    // OJO: no se puede chequear con "if (data.pricePerDay)" porque 0 es un
    // precio válido y da falsy en JS — eso dejaba el precio viejo sin avisar
    // si el admin lo ponía en 0.
    if (data.pricePerDay !== undefined) dataToUpdate.pricePerDay = data.pricePerDay;
    if (data.categoryId !== undefined) dataToUpdate.categoryId = data.categoryId;

    // "Stock Total" es el inventario FÍSICO. Cuántas unidades hay libres en
    // una fecha se calcula desde los alquileres (no se guarda), así que
    // editar este número nunca desincroniza nada; lo único a cuidar es no
    // bajarlo por debajo de lo que las reservas ya necesitan a la vez.
    const newTotal = data.totalStock;
    if (newTotal !== undefined) dataToUpdate.totalStock = newTotal;

    // Si se sube una foto nueva, guardamos la URL de la anterior para
    // liberarla en Cloudinary una vez que el reemplazo quedó guardado.
    const previous = data.imageUrl
      ? await this.prisma.product.findUnique({
          where: { id },
          select: { imageUrl: true },
        })
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (newTotal !== undefined) {
        // Con el producto bloqueado, ningún alquiler nuevo puede colarse entre
        // la comprobación de abajo y la escritura.
        await this.availability.lockProducts(tx, [id]);
        const current = await tx.product.findUnique({
          where: { id },
          select: { totalStock: true },
        });
        if (!current)
          throw new NotFoundException(`El producto con ID ${id} no existe.`);

        // Subirlo siempre se puede: una rotura puede haberlo dejado por debajo
        // de lo reservado y las unidades arregladas vuelven de a poco.
        const { peak, day } = await this.availability.futurePeak(tx, id);
        if (newTotal < peak && newTotal < current.totalStock) {
          throw new BadRequestException(
            `No podés bajar el stock total a ${newTotal}: hay alquileres vigentes que necesitan hasta ${peak} unidades a la vez` +
              `${day !== null ? ` (el ${formatDayIndex(day)})` : ''}. Ajustá o anulá esos alquileres primero.`,
          );
        }
      }

      const result = await tx.product.updateMany({
        where: { id },
        data: dataToUpdate,
      });
      if (result.count === 0)
        throw new NotFoundException(`El producto con ID ${id} no existe.`);
      return tx.product.findUniqueOrThrow({ where: { id } });
    });

    if (previous?.imageUrl && previous.imageUrl !== updated.imageUrl) {
      await this.cloudinaryService.deleteByUrl(previous.imageUrl);
    }
    return (await this.availability.withAvailability([updated]))[0];
  }

  async deleteProduct(id: number) {
    const hasHistory = await this.prisma.rentalItem.findFirst({
      where: { productId: id },
    });

    if (!hasHistory) {
      // Nunca se alquiló: no hay nada que preservar, se borra de verdad
      // (y su foto también, para no dejarla huérfana en Cloudinary).
      const deleted = await this.prisma.product.delete({ where: { id } });
      await this.cloudinaryService.deleteByUrl(deleted.imageUrl);
      return deleted;
    }

    // Tiene alquileres asociados: lo archivamos en vez de borrarlo. Un
    // borrado real se llevaría por delante el detalle de esos alquileres
    // (por la relación RentalItem → Product) y distorsionaría retroactivamente
    // las estadísticas de ingresos de ese producto. Archivado, desaparece del
    // catálogo público y del selector de "Nuevo Alquiler", pero el histórico
    // financiero queda intacto.
    return this.prisma.product.update({
      where: { id },
      data: { isArchived: true },
    });
  }
}
