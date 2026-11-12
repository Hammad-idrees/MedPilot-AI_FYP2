## MedPilot AI Backend – Auth, System Admin & User Provisioning

This document describes login, the **system admin** (fixed credentials from env), and **admin-created** doctor and receptionist accounts.  
Doctors and receptionists **do not self-sign up**; the System Admin logs in and creates their accounts; they then log in with the credentials they were given.

---

### Environment variables (.env)

Add these to your `.env` file (do not commit real values to version control):

| Variable | Description |
|----------|-------------|
| `JWT_SECRET` | Secret key for signing login tokens (e.g. a long random string). **Required** for login and protected routes. |
| `SYSTEM_ADMIN_EMAIL` | Email used to create the one system admin account on first startup. **Required** for seeding admin. |
| `SYSTEM_ADMIN_PASSWORD` | Password for that system admin. **Required** for seeding admin. |
| `SYSTEM_ADMIN_FULL_NAME` | Optional; default: `"System Administrator"`. |
| `SYSTEM_ADMIN_PHONE` | Optional; default: `"N/A"`. |
| `SYSTEM_ADMIN_HOSPITAL` | Optional; default: `"N/A"`. |

On server start, if `SYSTEM_ADMIN_EMAIL` and `SYSTEM_ADMIN_PASSWORD` are set and no user with role `SYSTEM_ADMIN` exists, that user is created. The admin then uses **login** with these credentials and can call the admin-only endpoints to create doctors and receptionists.

**Example (add to your `.env`):**

```env
JWT_SECRET=your-super-secret-jwt-key-change-in-production
SYSTEM_ADMIN_EMAIL=admin@medpilot.local
SYSTEM_ADMIN_PASSWORD=your-secure-admin-password
SYSTEM_ADMIN_FULL_NAME=System Administrator
```

---

### Login (all roles)

- **URL**: `POST /api/auth/login`
- **Body (JSON)**:
  - `email` (string, required, valid email)
  - `password` (string, required)

- **Success**: `200 OK`
  - **Body**: `{ "message": "Login successful", "token": "<JWT>", "user": { "id", "fullName", "email", "role", ... } }`
  - Use the `token` in the `Authorization` header for protected routes: `Authorization: Bearer <token>`.

- **Errors**:
  - Invalid email or password: `401 Unauthorized` — `{ "message": "Invalid email or password" }`
  - Validation failure: `400 Bad Request` — `{ "message": "Validation failed", "errors": [...] }`

---

### Protected admin endpoints

The following endpoints **require** a valid JWT and that the authenticated user has role **`SYSTEM_ADMIN`**. Send the token in the request header:

```http
Authorization: Bearer <your-login-token>
```

- If the token is missing or invalid: `401 Unauthorized` — `{ "message": "Authentication required" }` or `"Invalid or expired token"`.
- If the user is not a system admin: `401 Unauthorized` — `{ "message": "System admin access required" }`.

---

### Models (Prisma)

- **Role enum**
  - `DOCTOR`
  - `RECEPTIONIST`
  - `SYSTEM_ADMIN`

- **User**
  - `id` (Int, primary key, autoincrement)
  - `fullName` (String)
  - `email` (String, unique)
  - `password` (String, hashed with bcrypt)
  - `phoneNumber` (String)
  - `hospital` (String)
  - `role` (Role enum)
  - `doctorProfileId` (Int, optional, relation to `DoctorProfile`)
  - `receptionistProfileId` (Int, optional, relation to `ReceptionistProfile`)
  - `createdAt` (DateTime, default now)
  - `updatedAt` (DateTime, updatedAt)

- **DoctorProfile**
  - `id` (Int, primary key, autoincrement)
  - `specialization` (String)
  - `licenceNumber` (String, unique)
  - Relation back to `User`

- **ReceptionistProfile**
  - `id` (Int, primary key, autoincrement)
  - Relation back to `User`

> After editing `schema.prisma`, run `npx prisma migrate dev` with a valid `DATABASE_URL` to apply changes.

### Endpoints

Base path for auth routes:

- **`/api/auth`**

#### 1. System admin creates a doctor account (protected)

- **URL**: `POST /api/auth/admin/create-doctor`
- **Body (JSON)**:
  - `fullName` (string, required)
  - `email` (string, required, valid email)
  - `password` (string, required, min 8 chars)
  - `phoneNumber` (string, required)
  - `hospital` (string, required)
  - `specialization` (string, required)
  - `licenceNumber` (string, required, unique)

- **Validation**
  - Implemented with `express-validator` in `validators/authValidators.js`.
  - Common checks for required fields, email format, and password length.
  - On validation failure: `400 Bad Request` with
    - `message`: `"Validation failed"`
    - `errors`: array of `{ field, message }`.

- **Successful response**
  - **Status**: `201 Created`
  - **Body**:
    - `message`: `"Doctor account created successfully"`
    - `user`: safe user object without password, e.g.:
      - `id`
      - `fullName`
      - `email`
      - `phoneNumber`
      - `hospital`
      - `role`
      - `doctorProfile` (`id`, `specialization`, `licenceNumber`)
      - `createdAt`

- **Error cases**
  - Missing or invalid token / not system admin: `401 Unauthorized`
  - Email already exists:
    - **Status**: `409 Conflict`
    - `message`: `"An account with this email already exists"`
  - Unexpected server error:
    - **Status**: `500 Internal Server Error`
    - `message`: generic `"Something went wrong"`

#### 2. System admin creates a receptionist account (protected)

- **URL**: `POST /api/auth/admin/create-receptionist`
- **Body (JSON)**:
  - `fullName` (string, required)
  - `email` (string, required, valid email)
  - `password` (string, required, min 8 chars)
  - `phoneNumber` (string, required)
  - `hospital` (string, required)

- **Validation**
  - Uses the same common field validators as doctor signup.
  - On validation failure: `400 Bad Request` with the same structure as above.

- **Successful response**
  - **Status**: `201 Created`
  - **Body**:
    - `message`: `"Receptionist account created successfully"`
    - `user`: safe user object without password, e.g.:
      - `id`
      - `fullName`
      - `email`
      - `phoneNumber`
      - `hospital`
      - `role`
      - `receptionistProfile` (`id`)
      - `createdAt`

- **Error cases**
  - Missing or invalid token / not system admin: `401 Unauthorized`
  - Email already exists:
    - **Status**: `409 Conflict`
    - `message`: `"An account with this email already exists"`
  - Unexpected server error:
    - **Status**: `500 Internal Server Error`
    - `message`: generic `"Something went wrong"`

### Validation and error handling

- **Validation middleware**
  - Implemented in `middleware/validationMiddleware.js`.
  - Uses `validationResult` from `express-validator`.
  - Logs validation issues with Winston and returns structured `400` responses.

- **Global error handler**
  - Implemented in `middleware/errorHandler.js`.
  - Wraps all thrown `AppError` instances and unknown errors into safe HTTP responses.
  - Logs error details (message, stack, path, method) via Winston.

### Logging

- **Logger**
  - Configured in `utils/logger.js` using Winston.
  - JSON logs with timestamp and stack traces.
  - Log level:
    - `debug` in non-production.
    - `info` in production.
  - Used in:
    - `authService` for successful account creation.
    - Validation and error handlers for failures.

### Files touched

- `prisma/schema.prisma` – added `Role`, `User`, `DoctorProfile`, `ReceptionistProfile`.
- `utils/logger.js` – Winston logger configuration.
- `utils/errors.js` – shared error classes (`AppError`, `ValidationError`, `ConflictError`, `UnauthorizedError`, `InternalServerError`).
- `utils/jwt.js` – JWT sign/verify using `JWT_SECRET`.
- `database/ensureSystemAdmin.js` – seeds system admin from env on startup.
- `middleware/authMiddleware.js` – `requireAuth` (JWT), `requireSystemAdmin` (role check).
- `middleware/errorHandler.js` – global error handling middleware.
- `middleware/validationMiddleware.js` – request validation middleware.
- `validators/authValidators.js` – validators for login and admin-created doctor and receptionist accounts.
- `services/authService.js` – business logic for login and creating doctor and receptionist accounts.
- `controllers/authController.js` – HTTP controllers for login and admin-created user endpoints.
- `routes/authRoutes.js` – auth routing; login public; create-doctor and create-receptionist protected by `requireAuth` + `requireSystemAdmin`.
- `server.js` – runs `ensureSystemAdmin()` after DB connect.
- `app.js` – wired `/api/auth` routes and global error handler.

