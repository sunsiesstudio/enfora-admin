# Enfora Studio · Admin

Panel de edición de enforastudio.com en **admin.enforastudio.com** (GitHub Pages).

- **Entrar:** con tu email (enlace mágico de Firebase Authentication, proyecto `enfora-admin-ce4f3`). Solo los emails de `ALLOWED_EMAILS` pueden usarlo (por defecto `hola@enforastudio.com`).
- **Qué se edita:** el Journal (`blog/posts/*.json`), los textos y fotos de cada página (`content/pages/*.json`) y los colores y letras de la marca (`content/theme.json`) del repo **sunsiesstudio/enfora-studio**.
- **Cómo guarda:** `index.html` llama a la función `admin` (Firebase, `europe-west1`), que escribe en GitHub con un token que solo vive en el servidor. La web se regenera sola con la acción `admin-build.yml` del repo de la web.
- **Desplegar la función:** la acción `deploy-functions.yml` la publica cada vez que cambia `functions/`. Necesita dos secretos en este repo: `FIREBASE_SERVICE_ACCOUNT` (clave JSON de la cuenta de servicio del proyecto) y `SITE_GITHUB_TOKEN` (token fine-grained con Contents: read and write en `enfora-studio`).
