## MedPilot AI Backend – Patients (Receptionist)

This module lets a **RECEPTIONIST** user create patients and assign them to doctors.

### Auth

All endpoints below require:

- `Authorization: Bearer <JWT>`
- Logged-in user role: **`RECEPTIONIST`**

### 1) Create patient

- **URL**: `POST /api/patients`
- **Role**: `RECEPTIONIST`
- **Body (JSON)**:
  - `fullName` (string, required)
  - `dateOfBirth` (string, required, ISO date e.g. `"1999-01-31"`)
  - `gender` (string, required: `"MALE" | "FEMALE" | "OTHER"`)
  - `phoneNumber` (string, required)
  - `cnic` (string, required, unique)
  - `bloodGroup` (string, required)
  - `allergies` (string, optional)
  - `chronicDiseases` (string, optional)

- **Success**: `201 Created`
  - `{ message, patient }`

- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [{ field, message }] }`
  - `409` CNIC already exists: `{ message: "A patient with this CNIC already exists" }`
  - `401` auth/role failures: `{ message: "Authentication required" }` or `{ message: "Access denied" }`

### 2) List patients (for assignment UI)

- **URL**: `GET /api/patients`
- **Role**: `RECEPTIONIST`
- **Success**: `200 OK`
  - `{ patients: [{ id, fullName, cnic, dateOfBirth, gender, bloodGroup, assignedDoctorId, createdAt }] }`

- **Errors**
  - `401` auth/role failures: `{ message: "Authentication required" }` or `{ message: "Access denied" }`

### 3) Assign patient to doctor

- **URL**: `PUT /api/patients/:id/assign`
- **Role**: `RECEPTIONIST`
- **Params**
  - `id` (patient id, integer)
- **Body (JSON)**
  - `doctorId` (integer, required; must reference an existing `DOCTOR` user)

- **Success**: `200 OK`
  - `{ message, patient }`

- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [...] }`
  - `400` patient not found: `{ message: "Patient not found" }`
  - `400` invalid doctor: `{ message: "doctorId must reference an existing DOCTOR user" }`
  - `401` auth/role failures: `{ message: "Authentication required" }` or `{ message: "Access denied" }`

### 4) Delete patient

- **URL**: `DELETE /api/patients/:id`
- **Role**: `RECEPTIONIST`
- **Params**
  - `id` (patient id, integer)
- **Behavior**
  - Deletes the patient record even if it is currently assigned to a doctor.

- **Success**: `200 OK`
  - `{ message: "Patient deleted successfully" }`

- **Errors**
  - `400` validation: `{ message: "Validation failed", errors: [...] }`
  - `400` patient not found: `{ message: "Patient not found" }`
  - `401` auth/role failures: `{ message: "Authentication required" }` or `{ message: "Access denied" }`

### 5) Doctor: list my assigned patients

- **URL**: `GET /api/patients/my`
- **Role**: `DOCTOR`
- **Success**: `200 OK`
  - `{ patients: [...] }` (only patients where `assignedDoctorId` equals the logged-in doctor’s user id)

- **Errors**
  - `401` auth/role failures: `{ message: "Authentication required" }` or `{ message: "Access denied" }`

### 6) List doctors (for assignment UI)

- **URL**: `GET /api/users/doctors`
- **Role**: `RECEPTIONIST` (or `SYSTEM_ADMIN`)
- **Success**: `200 OK`
  - `{ doctors: [{ id, fullName, email, hospital, doctorProfile: { specialization } }] }`

- **Errors**
  - `401` auth/role failures: `{ message: "Authentication required" }` or `{ message: "Access denied" }`

### Files added

- `prisma/schema.prisma` – added `Gender` enum + `Patient` model + relations
- `routes/patientRoutes.js`
- `controllers/patientController.js`
- `services/patientService.js`
- `validators/patientValidators.js`
- `docs/patients.md`
- `routes/userRoutes.js`
- `controllers/userController.js`
- `services/userService.js`

