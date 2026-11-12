
This document explains the current frontend folder structure, which files power which screens (System Admin / Receptionist / Doctor), and how data flows through the app.

### Tech stack (current)

- React (Vite)
- TailwindCSS (via `@tailwindcss/vite`)
- React Router (`react-router-dom`)

---

## High-level architecture

The frontend is organized by **responsibility**:

- **`pages/`**: Route-level screens (Admin, Receptionist, Doctor, Auth)
- **`features/`**: Domain modules (auth, patients, adminUsers, users)
- **`components/ui/`**: Reusable presentational UI components (Button, Input, Alert, Select)
- **`services/`**: Generic HTTP client and shared request utilities
- **`layouts/`**: Shared app shell layout (sidebar, header area)
- **`routes/`**: Route guards (require login / allow only certain roles)
- **`utils/`**: Small shared utilities (e.g., role → landing route)

The overall pattern used is:

- **Page** renders UI and composes feature components
- **Feature hooks** call **feature services** which call the shared **HTTP client**
- **Auth context** stores JWT + user; services pass token to backend via `Authorization: Bearer <token>`

---

## Entry points

### `src/main.jsx`

- React root render
- Imports global styles: `src/index.css`

### `src/index.css`

- Tailwind import
- MedPilot theme tokens as CSS variables (your color palette)

### `src/App.jsx`

- Defines all routes using React Router.
- Wraps the whole app in `AuthProvider` (JWT/user state).

---

## Routing and access control

### `src/routes/RequireAuth.jsx`

- Guards all protected routes.
- If `user` is missing → redirects to `/login`.

### `src/routes/RoleGate.jsx`

- Role-based gate for a route.
- If a user tries to open a page outside their role, it redirects them to their role’s dashboard route.

### `src/utils/routing.js`

- Single mapping for “role → where to go after login”.
- Used by the login page to navigate users to the correct section:
  - `SYSTEM_ADMIN` → `/admin/users/create`
  - `RECEPTIONIST` → `/receptionist/patients/create`
  - `DOCTOR` → `/dashboard/doctor`

---

## Layout

### `src/layouts/AppShell.jsx`

This is the shared authenticated layout:

- Sidebar (left) + main content area
- The sidebar shows different navigation groups depending on role:
  - **System Admin**: User Management (Create/Edit/Delete)
  - **Receptionist**: Patients (Add patient / Assign to doctor)
  - **Doctor**: currently no sidebar items (easy to add later)
- Logout button clears auth state (JWT + user)

All dashboards and role pages render inside `AppShell`.

---

## Auth (Login + session)

### Files

- `src/features/auth/context/AuthContext.jsx`
  - Stores `token` + `user`
  - Persists them using `authStorage`
  - Exposes `logout()` for clearing session

- `src/features/auth/utils/authStorage.js`
  - `localStorage` get/set for token and user JSON

- `src/features/auth/services/authService.js`
  - API call: `POST /api/auth/login`

- `src/features/auth/hooks/useLogin.js`
  - Wraps login request with loading + error states
  - On success: sets token + user in `AuthContext`

- `src/pages/auth/LoginPage.jsx`
  - Login form UI
  - On success, navigates using `getDashboardPathForRole(role)` from `src/utils/routing.js`

---

## System Admin screens (User Management)

### Routes (see `src/App.jsx`)

- `/admin/users/create` → `src/pages/admin/users/AdminCreateUserPage.jsx`
- `/admin/users/edit` → `src/pages/admin/users/AdminEditUserPage.jsx` (placeholder)
- `/admin/users/delete` → `src/pages/admin/users/AdminDeleteUserPage.jsx` (placeholder)

### Create users feature (Admin)

- `src/features/adminUsers/components/CreateUserCard.jsx`
  - Renders a create-user form (Doctor or Receptionist)
  - Shows success/error states

- `src/features/adminUsers/hooks/useAdminUserCreate.js`
  - Calls backend admin endpoints using the JWT from `AuthContext`

- `src/features/adminUsers/services/adminUsersService.js`
  - `POST /api/auth/admin/create-doctor`
  - `POST /api/auth/admin/create-receptionist`

### Dashboard shortcut page

- `src/pages/dashboards/SystemAdminDashboard.jsx`
  - Contains buttons to navigate to Create/Edit/Delete
  - (Main admin work happens in `/admin/users/*`)

---

## Receptionist screens (Patients)

### Routes

- `/receptionist/patients/create` → `src/pages/receptionist/patients/ReceptionistCreatePatientPage.jsx`
- `/receptionist/patients/assign` → `src/pages/receptionist/patients/ReceptionistAssignPatientPage.jsx`

### Patients feature module

- `src/features/patients/services/patientsService.js`
  - `POST /api/patients` (create patient)
  - `PUT /api/patients/:id/assign` (assign to doctor)

- `src/features/patients/services/patientsQueryService.js`
  - `GET /api/patients` (list patients for dropdown)

- `src/features/patients/hooks/useCreatePatient.js`
  - Create patient: loading/error/success

- `src/features/patients/hooks/useAssignPatient.js`
  - Assign patient: loading/error/success

- `src/features/patients/hooks/usePatients.js`
  - Loads patient list for dropdown selection in assignment screen

- `src/features/patients/utils/errors.js`
  - Maps backend validation errors (`errors: [{ field, message }]`) to field-level UI errors

### Doctors list used by receptionist

- `src/features/users/services/usersService.js`
  - `GET /api/users/doctors`

- `src/features/users/hooks/useDoctors.js`
  - Loads doctor list (dropdown for assignment screen)

### UI components used here

- `src/components/ui/Input.jsx`
- `src/components/ui/Select.jsx`
- `src/components/ui/Button.jsx`
- `src/components/ui/Alert.jsx`

---

## Doctor screens (Assigned Patients)

### Route

- `/dashboard/doctor` → `src/pages/dashboards/DoctorDashboard.jsx`

### Doctor patients feature

- `src/features/patients/services/doctorPatientsService.js`
  - `GET /api/patients/my` (doctor sees only their assigned patients)

- `src/features/patients/hooks/useMyAssignedPatients.js`
  - Loads doctor’s assigned patient list + refresh button support

- `src/features/patients/components/PatientCard.jsx`
  - Card list UI (clickable)

- `src/features/patients/components/PatientDetailsPanel.jsx`
  - Displays all patient fields when a card is selected

---

## Shared HTTP client

### `src/services/httpClient.js`

- Centralized `fetch` wrapper used by all feature services.
- Adds `Authorization: Bearer <token>` when token is provided.
- Default base URL is `http://localhost:5000/api` (or `VITE_API_BASE_URL`).
- Throws `HttpError` containing:
  - `status`
  - `data` (parsed JSON error body when available)

---

## Where to add new features next

Recommended pattern:

- Create a new domain folder: `src/features/<featureName>/`
  - `services/` for API calls
  - `hooks/` for state + orchestration
  - `components/` for feature UI blocks
- Create route-level pages under `src/pages/<role or area>/...`
- Add routes in `src/App.jsx`
- Add role navigation links in `src/layouts/AppShell.jsx`

