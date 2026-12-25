import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { GALLERY_EVENT_TYPES } from '../event-types';

// Antes el título se leía directo del body sin pasar por un DTO: a diferencia
// del resto de los endpoints de escritura del backend, no tenía ni chequeo de
// tipo ni límite de tamaño.
export class CreateGalleryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  // Se aplica a todas las fotos del lote subido junto (el panel sube varias
  // fotos de un mismo evento a la vez). Opcional: una foto sin tipo sirve para
  // todo tipo de eventos.
  @IsOptional()
  @IsIn(GALLERY_EVENT_TYPES)
  eventType?: string;

  // "true": las fotos del lote son de UN evento (la primera es la portada y las
  // demás se ven al abrirlo). Si no viene, cada foto es un evento aparte. Es
  // texto porque un formulario con archivos manda todo como texto.
  @IsOptional()
  @IsIn(['true', 'false'])
  sameEvent?: 'true' | 'false';
}
