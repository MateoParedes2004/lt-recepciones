-- Galería: descripción de cada evento y sus fotos extra (ver GalleryPhoto en schema.prisma).
-- Solo agrega una columna opcional y una tabla: no toca datos existentes.

-- AlterTable
ALTER TABLE "GalleryImage" ADD COLUMN     "description" TEXT;

-- CreateTable
CREATE TABLE "GalleryPhoto" (
    "id" SERIAL NOT NULL,
    "galleryImageId" INTEGER NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GalleryPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GalleryPhoto_galleryImageId_idx" ON "GalleryPhoto"("galleryImageId");

-- AddForeignKey
ALTER TABLE "GalleryPhoto" ADD CONSTRAINT "GalleryPhoto_galleryImageId_fkey" FOREIGN KEY ("galleryImageId") REFERENCES "GalleryImage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
