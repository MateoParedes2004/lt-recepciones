import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { cleanLabel } from '../../common/trim';
import { GALLERY_EVENT_TYPES } from '../event-types';

// Para corregir los datos de un evento ya subido (ej. los que se cargaron
// antes de que existiera eventType, o un título puesto mal).
// No incluye imageUrl/isVisible: la portada se cambia eligiendo otra foto del
// evento (PATCH /gallery/:id/photos/:photoId/cover) y la visibilidad ya tiene
// su propio endpoint (PATCH /gallery/:id/toggle).
export class UpdateGalleryDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  // null (o vacío) la borra.
  @IsOptional()
  @Transform(cleanLabel)
  @IsString()
  @MaxLength(500)
  description?: string | null;

  // null vuelve a dejar la foto para todo tipo de eventos.
  @IsOptional()
  @IsIn(GALLERY_EVENT_TYPES)
  eventType?: string | null;
}
