# LT Recepciones  
> Sistema web profesional de recepción y gestión de usuarios.

[![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/nestjs-%23E0234E.svg?style=for-the-badge&logo=nestjs&logoColor=white)](https://nestjs.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/docker-%230db7ed.svg?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

Este es un proyecto **Full Stack** desarrollado de forma independiente, abarcando desde el diseño de la arquitectura hasta el despliegue final. El sistema permite gestionar de manera eficiente el flujo de clientes desde un panel administrativo y facilitar la comunicación directa vía WhatsApp para atención inmediata.

##  Demo de Producción
 [Próximamente: Link del deploy]

---

##  Funcionalidades Destacadas
* **Gestión de Catálogo:** Implementación de lógica de ordenamiento alfabético desde la base de datos para garantizar una navegación fluida.
* **Sencilla y eficaz Experiencia de Usuario (UX):** Desarrollo de selectores de cantidad dinámicos con validación de inventario en tiempo real y alertas visuales.
* **Sistema de Recepción:** Formulario de registro automatizado con redirección inteligente a WhatsApp.
* **Panel Administrativo Proporcional:** Dashboard para la visualización de registros, ciudades habilitadas para entregas y analíticas de visitas diarias.
* **Arquitectura Responsive:** Interfaz adaptada minuciosamente para escritorio y dispositivos móviles, respetando la identidad visual corporativa.

##  Stack Tecnológico

### Frontend
* **React / Next.js:** Interfaz dinámica con renderizado optimizado.
* **Tailwind CSS:** Diseño moderno basado en componentes.
* **TypeScript:** Tipado estático estricto en el 98% del código para máxima estabilidad.

### Backend
* **NestJS:** Framework estructurado para una lógica de negocio escalable.
* **Prisma ORM:** Manejo avanzado de entidades y consultas eficientes a la base de datos.
* **PostgreSQL:** Base de datos relacional para la persistencia segura de la información.

### DevOps & Calidad
* **Docker & Docker Compose:** Contenedorización completa del entorno de desarrollo.
* **Git/GitHub:** Control de versiones bajo estándares de la industria.
* **GitHub Actions:** verificación automática (tipos, pruebas y build) en cada push, y copia de seguridad diaria y cifrada de la base, con prueba de restauración (ver [docs/copias-de-seguridad.md](docs/copias-de-seguridad.md)).
* **Migraciones de Prisma:** cada cambio en la base queda registrado en `backend/prisma/migrations` y se aplica solo en cada deploy, con freno ante pérdida de datos (ver [docs/migraciones.md](docs/migraciones.md)).
* **Sentry (opcional):** aviso de errores del servidor y del navegador, sin datos personales (ver [docs/avisos-de-errores.md](docs/avisos-de-errores.md)).

---

##  Estructura del Sistema
```text
lt-recepciones/
├── frontend/       # Aplicación React + TypeScript
├── backend/        # API REST con NestJS
├── docker-compose.yml # Orquestación de infraestructura
└── .gitignore      # Protección de secretos y variables de entorno
```
##  Galería de Desarrollo

### Vistas Principales del Sistema
| Galería de Trabajos | Panel Administrativo |
| :---: | :---: |
| ![Formulario ágil](https://github.com/user-attachments/assets/adae8f31-bb56-4059-9c72-571caf9b57bf) | ![Dashboard](https://github.com/user-attachments/assets/103145fe-f713-409a-9dfa-5a75943ed416) |
| *Formulario ágil de ingreso* | *Dashboard y analíticas* |

| Catálogo Inteligente | Diseño Responsive |
| :---: | :---: |
| ![Catálogo](https://github.com/user-attachments/assets/e0c8cebc-ebf3-40a1-8952-2c4fde18b81c) | ![Responsive](https://github.com/user-attachments/assets/037af468-ed86-4145-80c5-98d2199ae834) |
| *Orden alfabético y stock* | *Adaptación total a dispositivos móviles* |

<details>
<summary><strong> Ver más pantallas del flujo completo (Haz clic aquí)</strong></summary>
<br>


<img width="1902" height="870" alt="screen4" src="https://github.com/user-attachments/assets/6a738d21-a1dc-428a-bf6b-0b6bdc74f52a" />
<img width="1903" height="877" alt="screen5" src="https://github.com/user-attachments/assets/1557ef3b-65f2-407b-90a4-16f392a045a5" />
<img width="1902" height="872" alt="screen6" src="https://github.com/user-attachments/assets/b1c22fea-ab89-46a2-892b-b4942d1545fa" />
<img width="1898" height="505" alt="screen7" src="https://github.com/user-attachments/assets/f2dcd555-78ba-48f0-ba53-1904c064499f" />
<img width="1906" height="873" alt="screen8" src="https://github.com/user-attachments/assets/fa4fdbac-4dbc-42b9-9e40-71fd2f4141b5" />
<img width="1898" height="874" alt="screen11" src="https://github.com/user-attachments/assets/cf8d8d92-cfd1-4686-8a40-9e38393f6be5" />
<img width="1918" height="914" alt="screen12" src="https://github.com/user-attachments/assets/b87ec880-52a2-4dee-851b-a23dd6689814" />
<img width="605" height="584" alt="screen13" src="https://github.com/user-attachments/assets/7d710ca5-0e0c-4968-a79e-b17abfdd54cc" />
<img width="1900" height="865" alt="screen14" src="https://github.com/user-attachments/assets/e54665c7-4f3c-4eaa-892b-9f2593919c33" />
<img width="1896" height="923" alt="screen18" src="https://github.com/user-attachments/assets/32fe6d83-940d-4036-9070-33940111144f" />
<img width="906" height="750" alt="screen19" src="https://github.com/user-attachments/assets/acd85327-cce7-4812-93c5-de7a12fc0cbb" />
<img width="1904" height="939" alt="screen20" src="https://github.com/user-attachments/assets/962b4896-6715-4849-ad48-6baed5fc7420" />
<img width="1903" height="917" alt="screen21" src="https://github.com/user-attachments/assets/80624c9e-ee8a-433a-9a7f-a141b0ff4275" />

</details>
---

##  Autor
**Mateo Paredes** Estudiante de Ingeniería en Informática - **Universidad Americana**, Asunción PY.  
**Full Stack Developer** especializado en React, NestJS y arquitecturas con Docker.

*  [mateoparedesr02@gmail.com](mailto:mateoparedesr02@gmail.com)
*  [GitHub](https://github.com/MateoParedes2004)
*  [LinkedIn](https://www.linkedin.com/in/mateo-paredes-705648313)

---

##  Aviso de Propiedad Intelectual
**© 2026 Mateo Paredes - Todos los derechos reservados.** El código fuente de este repositorio se muestra exclusivamente con fines de **portafolio profesional**. Queda prohibida la reproducción, distribución o uso comercial total o parcial de este software sin la autorización expresa del autor.
