# Enfora Studio · Admin

Panel de edición de enforastudio.com en **admin.enforastudio.com** (GitHub Pages).

- **Entrar:** con email y contraseña, o con un enlace por email (Firebase Authentication, proyecto `enfora-admin-ce4f3`). La contraseña necesita el proveedor *Correo electrónico/contraseña* activado en Firebase → Authentication → Método de acceso; la primera vez se crea con «¿Primera vez u olvidaste la contraseña?». Solo los emails de `ALLOWED_EMAILS` pueden usarlo (por defecto `hola@enforastudio.com`).
- **Qué se edita:** el Journal (`blog/posts/*.json`), los textos y fotos de cada página (`content/pages/*.json`) y los colores y letras de la marca (`content/theme.json`) del repo **sunsiesstudio/enfora-studio**.
- **Cómo guarda:** `index.html` llama a la función `admin` (Firebase, `europe-west1`), que escribe en GitHub con un token que solo vive en el servidor. La web se regenera sola con la acción `admin-build.yml` del repo de la web.
- **Desplegar la función:** la acción `deploy-functions.yml` la publica cada vez que cambia `functions/`. Necesita dos secretos en este repo: `FIREBASE_SERVICE_ACCOUNT` (clave JSON de la cuenta de servicio del proyecto) y `SITE_GITHUB_TOKEN` (token fine-grained con Contents: read and write en `enfora-studio`).
- **Acceso de un hotel:** en *Demos → Acceso de los hoteles* se añade el email del hotel. Entra en admin.enforastudio.com, crea su contraseña con «¿Primera vez u olvidaste la contraseña?» y solo ve «Mi web». Las reglas están en `functions/hotels.js` y se prueban con `npm test --prefix functions`.
