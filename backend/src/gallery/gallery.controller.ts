import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseInterceptors,
  UploadedFiles,
  UseGuards,
  ParseIntPipe,
} from '@nestjs/common';
import { GalleryService } from './gallery.service';
import { FilesInterceptor } from '@nestjs/platform-express'; // 👈 Cambiado a FilesInterceptor
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { multerImageOptions } from '../common/multer-image.config';
import { CreateGalleryDto } from './dto/create-gallery.dto';
import { UpdateGalleryDto } from './dto/update-gallery.dto';
import { SkipThrottle } from '@nestjs/throttler';

@Controller('gallery')
export class GalleryController {
  constructor(private readonly galleryService: GalleryService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  @UseInterceptors(FilesInterceptor('images', 20, multerImageOptions)) // 👈 Ahora espera un campo llamado 'images'
  create(
    @UploadedFiles() files: Array<Express.Multer.File>,
    @Body() body: CreateGalleryDto,
  ) {
    return this.galleryService.create(files, body);
  }

  // Corrige título/descripción/tipo de un evento ya subido. Va antes de
  // ":id/toggle" en el archivo solo por orden de lectura; Nest no confunde
  // las dos porque tienen distinta cantidad de segmentos en la ruta.
  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: UpdateGalleryDto) {
    return this.galleryService.update(id, body);
  }

  // Público: solo devuelve las fotos visibles. Sin límite por IP (ver products.controller).
  @SkipThrottle()
  @Get()
  findAll() {
    return this.galleryService.findAll(false);
  }

  // Admin: devuelve también las fotos ocultas. Antes esto dependía de un
  // query param (?admin=true) sin ningún guard — cualquiera podía pedirlo
  // directo y ver fotos que el admin había ocultado desde el panel.
  @UseGuards(JwtAuthGuard)
  @Get('admin')
  findAllAdmin() {
    return this.galleryService.findAll(true);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id/toggle')
  toggleVisibility(@Param('id', ParseIntPipe) id: number) {
    return this.galleryService.toggleVisibility(id);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.galleryService.remove(id);
  }

  // Las demás fotos de un evento: solo se ven al abrirlo, no en la grilla.
  @UseGuards(JwtAuthGuard)
  @Post(':id/photos')
  @UseInterceptors(FilesInterceptor('images', 20, multerImageOptions))
  addPhotos(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFiles() files: Array<Express.Multer.File>,
  ) {
    return this.galleryService.addPhotos(id, files);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id/photos/:photoId')
  removePhoto(
    @Param('id', ParseIntPipe) id: number,
    @Param('photoId', ParseIntPipe) photoId: number,
  ) {
    return this.galleryService.removePhoto(id, photoId);
  }

  // La foto elegida pasa a ser la portada del evento.
  @UseGuards(JwtAuthGuard)
  @Patch(':id/photos/:photoId/cover')
  setCover(
    @Param('id', ParseIntPipe) id: number,
    @Param('photoId', ParseIntPipe) photoId: number,
  ) {
    return this.galleryService.setCover(id, photoId);
  }
}
