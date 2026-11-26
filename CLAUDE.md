# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Course project: CRUD for users (`Usuario`), their phones (`Telefono`), a social network catalog (`RedSocial`) and each user's profiles on those networks (`PerfilSocial`, N:M). Express 4 + mysql2 API in `BACKEND/`, vanilla HTML/CSS/JS in `FRONTEND/`. Requires Node 18+ and MySQL 8+.

Identifiers, comments, UI strings, API paths and JSON keys are in Spanish; keep new code the same. Backend comments are written without accents.

## Commands

Database setup, from the repo root:

```bash
mysql -u root -p < parametrization/db_relational_model/DB_relational_model.sql
```

Then, as root in MySQL (password: `DB_PASSWORD` in `BACKEND/.env.example`):

```sql
CREATE USER IF NOT EXISTS 'personal_manager'@'localhost' IDENTIFIED BY '<DB_PASSWORD>';
GRANT ALL PRIVILEGES ON personal_management.* TO 'personal_manager'@'localhost';
```

The script uses `CREATE TABLE IF NOT EXISTS`, so re-running it does not apply column changes to existing tables.

Backend (API on http://localhost:3000), from `BACKEND/`:

```bash
npm install
cp -n .env.example .env   # only creates .env if missing
npm start                 # node src/index.js; or: npm run dev (nodemon)
```

The server starts even when MySQL is unreachable; check the console for `Conexion a MySQL exitosa`. `.env` is read from the working directory, so run from `BACKEND/`.

Frontend (http://localhost:8000):

```bash
cd FRONTEND
python3 -m http.server 8000
```

Tests, from `BACKEND/` (`node:test`; there is no linter or build step):

```bash
npm test
node --test tests/models.test.js                                      # one file
node --test --test-name-pattern="29 de febrero" tests/models.test.js  # one test
```

`models.test.js` and `services.test.js` need no database (the latter stubs `pool.execute`). `api.test.js` starts a private, temporary `mysqld` loaded with the schema script and never touches the development database; set `MYSQLD_PATH` if `mysqld` is not found. The frontend has no automated tests, so check it in a browser.

## Backend architecture

`src/index.js` starts the server with the Express app built in `src/config/app.js`.

Request flow: `routes/` → `validarCon(validator)` → `controllers/` → service instance → model object → `pool.execute` → model object → controller responds with `.toJSON()`.

### Layer rules

- `models/` holds only the four domain classes: no SQL, no DAO files. All value validation lives in their setters.
- `services/` are classes that own business logic and persistence. Every CRUD method first builds a model object from its input, then runs the query reading that object through getters. Never pass raw request values to SQL.
- Each service keeps its SQL as static strings in a frozen `SQL` constant, run with `pool.execute` (prepared statements). Never use `pool.query` or interpolate values.
- Services map rows to model instances and return those, never raw rows.
- Every public service method has a `try/catch` that calls `registrarError('Clase.metodo', error)` and rethrows the same error. Inside the `try`, use `return await`, or rejections skip the `catch`.
- `controllers/` are modules of plain `async` functions (no classes). Each instantiates its service once at module level (`UsuarioService` receives a `TelefonoService` and a `PerfilSocialService`), and every handler has a `try/catch` ending in `next(error)`.

### Models

- Private fields with getters/setters. A setter either stores a valid value or throws a 400, using the helpers in `utils/sanitizers.js`.
- Constructors are positional and skip `null`/`undefined` arguments, so an object can hold just an id for lookups. Call `validarIdentificador()`, `validarDatos()` or `validarUsuario()` before using it in a query.
- Rows read from MySQL go through the same setters: a row that breaks a rule makes the read fail.
- `Usuario.edad` is read-only, computed by `calcularEdad()` from `fechaNacimiento`. It is written to the `edad` column on create and update but never read back.
- Relation attributes (`Telefono.usuario`, `PerfilSocial.usuario` and `.redSocial`) hold either an id or a model instance; use `idDeReferencia()` when you need the id.
- Getters return copies of arrays and dates. `toJSON()` is the API contract.

`parametrization/js_clases/` contains the original reference classes. Nothing imports them and `BACKEND/src/models/` has since diverged; edit the latter.

### Validation and errors

Required fields are also checked by `utils/validators.js` in route middleware, which responds `400 {error, detalles}`. Adding a field touches the schema, the model setter, that validator, the service (SQL and row mapper), and the form and organism in the frontend.

Services throw `crearError(message, status)`. `middleware/errorHandler.js` also maps MySQL errors (missing foreign key → 400, referenced row → 409, duplicate key → 409), and services rely on that instead of pre-checking. Error bodies are `{error}` or `{error, detalles}`.

## API behavior

Resources under `/api`: `usuarios`, `telefonos`, `redes-sociales`, `perfiles-sociales`. See `README.md` for the endpoint reference and `src/routes/` for the source of truth.

- Only `usuarios` has a get-by-id route.
- A social profile is addressed by its composite key `/perfiles-sociales/:redSocialId/:usuarioId`; `PUT` changes only `urlPerfil`.
- `GET /usuarios` lists active users with `telefonos` and `perfilesSociales` left empty (not loaded). `GET /usuarios/:id`, `POST` and `PUT` return them populated.
- Deleting a user is logical (`estado = 0`) and no endpoint reactivates one; get-by-id still returns it. All other deletes are physical.
- `PUT` replaces the whole record: omitted optional fields become `null`, and an omitted phone `activo` becomes `1`. A phone's owner never changes.
- Client values for `edad` and `estado` are ignored.
- A `fechaNacimiento` later than today is rejected with 400 by the `Usuario` setter. Because reads use the same setter, a future date stored directly in the database makes user reads fail.
- `fechaNacimiento` is a `DATETIME` and mysql2 has no `dateStrings` option, so responses carry a full ISO timestamp, not `yyyy-mm-dd`.
- Every text column is `VARCHAR(45)`, URLs included. `MAX_VARCHAR` in `sanitizers.js` mirrors this.

CORS is configured inline in `src/config/app.js` from `CORS_ORIGIN` (comma-separated). `.env.example` lists only `http://localhost:8000`, so with it the frontend fails when opened through `127.0.0.1`.

## Frontend architecture

- No modules or bundler: files declare globals and `index.html` loads them in dependency order (config → utils → molecules → api → organisms → main). Register new scripts there.
- `js/api/*Api.js` wrap `fetch` and throw the backend's message. `js/organisms/*Organism.js` is one IIFE per tab, holding that tab's list state. The API base URL is in `js/config.js`.
- The phone and profile tabs build their selects from lists held by the user and network organisms. `main.js` initializes those two first, and mutations must call the dependents' `refrescarSelect*()` explicitly.
- The user list holds only active users, but their phones and profiles remain. Edit forms lock the owner and use `seleccionarOpcion()` so a deactivated owner stays selected.
- `mejorarSelectBuscable()` overlays a searchable combobox on a `<select>`. The select stays the source of truth: keep reading and writing its `value` and `disabled`.
- Pass backend data through `escaparHtml()` before putting it in `innerHTML`.

## UI constraints

From the assignment (`notas_implementacion.md`): vanilla only, Vercel design system, Atomic Design (atoms, molecules, organisms), a single screen with header tabs where each module can create, edit and list, and `async`/`fetch` calls.

Use the variables in `css/tokens.css` (which also defines dark mode) instead of literal values. Classes are kebab-case BEM (`entity-form__title`, `btn--primary`, `is-active`).

## Docs and commits

`README.md`, `DEVELOPMENT.md`, `CONTRIBUTING.md`, `QUICKSTART.md` and `PROJECT_STATUS.md` are in Spanish. The database user is `personal_manager` (`notas_implementacion.md` also shows `personal_management`, which is the database name).

Commits follow Conventional Commits (`feat:`, `fix:`, `docs:`, ...).
