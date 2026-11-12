const { test, expect } = require("./fixtures");

const unique = () => String(Date.now()).slice(-9);
const PATIENT_NAMES = ["Usman Tariq", "Mariam Aslam", "Bilal Ahmed", "Hamza Raza", "Muhammad Imran"];

async function tokenOf(page) {
  return page.evaluate(() => localStorage.getItem("medpilot.token"));
}

async function createUser(page, { role, name, email, password }) {
  await page.goto("/admin/users/create");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: `Create ${role}`, exact: true }) });
  await form.getByRole("textbox", { name: "Full name *" }).fill(name);
  await form.getByRole("textbox", { name: "Email *" }).fill(email);
  await form.getByRole("textbox", { name: "Password *" }).fill(password);
  await form.getByRole("textbox", { name: "Phone number *" }).fill("+92 300 1234567");
  await form.getByRole("textbox", { name: "Hospital / Clinic *" }).fill("E2E Test Hospital");
  if (role === "Doctor") {
    await form.getByRole("textbox", { name: "Specialization *" }).fill("Cardiology");
    await form.getByRole("textbox", { name: "Licence number *" }).fill(`PMDC-${unique()}`);
  }
  await form.getByRole("button", { name: `Create ${role}`, exact: true }).click();
}

test.describe("audit log", () => {
  test("a lab administrator sees who did what, can filter it, and finds no patient content in it", async ({ as }) => {
    // make sure there is a denied request to find: a receptionist asks for something only doctors may do
    const receptionist = await as("receptionist");
    await receptionist.goto("/");
    await receptionist.request.post("/api/predictive/patients/1/assess", { headers: { Authorization: `Bearer ${await tokenOf(receptionist)}` }, data: {} });

    const page = await as("labadmin");
    await page.goto("/admin/audit-log");
    await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
    await expect(page.getByText(/ids and routes only, never patient details/)).toBeVisible();
    await expect(page.getByRole("row").nth(1)).toBeVisible();

    // filter by action: only denied requests remain
    await page.getByLabel("Action").selectOption("DENIED");
    await page.getByRole("button", { name: "Apply filters" }).click();
    // wait until the filtered list has replaced the unfiltered one: every row is DENIED
    await expect
      .poll(async () => {
        const actions = await page.getByRole("row").evaluateAll((rows) => rows.slice(1).map((row) => row.cells[2]?.innerText.trim()));
        return actions.length > 0 && actions.every((action) => action === "DENIED");
      })
      .toBe(true);

    // the log holds ids, routes and statuses: never a patient's name, CNIC or phone number
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(page.getByRole("row").nth(1)).toBeVisible();
    const text = await page.locator("main").innerText();
    for (const name of PATIENT_NAMES) expect(text).not.toContain(name);
    expect(text).not.toMatch(/\d{5}-?\d{7}-?\d/);
  });

  test("only the lab administrator and the system administrator can open it", async ({ as }) => {
    for (const role of ["doctor", "receptionist", "researcher", "student"]) {
      const page = await as(role);
      await page.goto("/admin/audit-log");
      await expect(page, `${role} must not stay on the audit log`).not.toHaveURL(/audit-log/);
      const response = await page.request.get("/api/admin/audit-logs", { headers: { Authorization: `Bearer ${await tokenOf(page)}` } });
      expect([401, 403, 404]).toContain(response.status());
    }
  });
});

test.describe("user administration", () => {
  test("the administrator creates a user of every role, edits one, and deletes one; the new accounts can sign in", async ({ as, browser, baseURL }) => {
    const admin = await as("admin");
    const suffix = unique();
    const password = `E2e-${suffix}-Pass!`;
    const people = [
      { role: "Doctor", name: `E2E Doctor ${suffix}`, email: `e2e.doctor.${suffix}@e2e.medpilot.local` },
      { role: "Receptionist", name: `E2E Receptionist ${suffix}`, email: `e2e.reception.${suffix}@e2e.medpilot.local` },
      { role: "Lab admin", name: `E2E Lab ${suffix}`, email: `e2e.lab.${suffix}@e2e.medpilot.local` },
      { role: "Researcher", name: `E2E Researcher ${suffix}`, email: `e2e.research.${suffix}@e2e.medpilot.local` },
      { role: "Student", name: `E2E Student ${suffix}`, email: `e2e.student.${suffix}@e2e.medpilot.local` },
    ];
    for (const person of people) {
      await createUser(admin, { ...person, password });
      await expect(admin.getByText(/created|success/i).first(), `${person.role} was created`).toBeVisible({ timeout: 20_000 });
    }

    // each new account really signs in, and lands where its role belongs
    const landings = { Researcher: /research\/dataset/, Student: /demo\/patients/ };
    for (const person of people.filter((p) => landings[p.role])) {
      const context = await browser.newContext({ baseURL });
      const page = await context.newPage();
      await page.goto("/login");
      await page.getByLabel("Email address").fill(person.email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign In" }).click();
      await expect(page).toHaveURL(landings[person.role], { timeout: 30_000 });
      await context.close();
    }

    // edit: the phone number
    await admin.goto("/admin/users/edit");
    await admin.getByPlaceholder("Search by name, email, hospital…").fill(people[3].email);
    await admin.getByRole("button", { name: new RegExp(people[3].email) }).click();
    await admin.getByPlaceholder("+92 300 0000000").fill("+92 321 7654321");
    await admin.getByRole("button", { name: "Save changes" }).click();
    await expect(admin.getByText(/updated successfully|Saved/i).first()).toBeVisible({ timeout: 20_000 });

    // delete needs the word DELETE
    await admin.goto("/admin/users/delete");
    await admin.getByRole("textbox", { name: "Search" }).fill(people[4].email);
    await admin.getByRole("combobox", { name: "User" }).selectOption({ index: 1 });
    const confirm = admin.getByRole("button", { name: "Delete user" });
    await expect(confirm).toBeDisabled();
    await admin.getByRole("textbox", { name: /to confirm/ }).fill("DELETE");
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(admin.getByText(/deleted successfully|Deleted/i).first()).toBeVisible({ timeout: 20_000 });

    // and the deleted student can no longer sign in
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email address").fill(people[4].email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/login/);
    await context.close();
  });

  test("a role other than the administrator cannot reach user management", async ({ as }) => {
    for (const role of ["doctor", "labadmin"]) {
      const page = await as(role);
      await page.goto("/admin/users/create");
      await expect(page, `${role} must not stay on user management`).not.toHaveURL(/admin\/users/);
    }
  });
});

test.describe("research and learning roles", () => {
  test("the researcher's dataset is de-identified: no names, CNIC, phone numbers or free text, and no demo patients", async ({ as }) => {
    const page = await as("researcher");
    await page.goto("/research/dataset");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download dataset/ }).click();
    const file = await download;
    const chunks = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    const data = JSON.parse(raw);
    expect(JSON.stringify(data).length).toBeGreaterThan(100);

    for (const name of PATIENT_NAMES) expect(raw).not.toContain(name);
    expect(raw).not.toContain("Demo Patient");
    // the hashed subject ids are random hex and can contain any run of digits: look for identifiers in everything else
    const withoutSubjectIds = raw.replace(/"subjectId":\s*"[0-9a-f]+"/g, '"subjectId": ""');
    expect(withoutSubjectIds).not.toMatch(/\d{5}-?\d{7}-?\d/); // a CNIC
    expect(withoutSubjectIds).not.toMatch(/\b03\d{9}\b|\+92\s?\d{3}/); // a phone number
    expect(raw).not.toMatch(/"(fullName|name|cnic|phoneNumber|phone|email|address)"\s*:/i);
  });

  test("the student sees only the fictional demo patients, with nothing to edit, and the real records are out of reach", async ({ as }) => {
    const page = await as("student");
    await page.goto("/demo/patients");
    await expect(page.getByRole("button", { name: /Demo Patient Alpha/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Demo Patient Beta/ })).toBeVisible();
    const text = await page.locator("main").innerText();
    for (const name of PATIENT_NAMES) expect(text).not.toContain(name);

    await page.getByRole("button", { name: /Demo Patient Alpha/ }).click();
    await expect(page.getByRole("button", { name: /save|delete|add|create|edit/i })).toHaveCount(0);

    const token = await tokenOf(page);
    const real = await page.request.get("/api/patients", { headers: { Authorization: `Bearer ${token}` } });
    const body = real.ok() ? await real.text() : "";
    for (const name of PATIENT_NAMES) expect(body).not.toContain(name);
    for (const route of ["/doctor/patient-profile", "/receptionist/patients/create", "/admin/audit-log"]) {
      await page.goto(route);
      await expect(page).not.toHaveURL(new RegExp(route.replace(/\//g, "\\/")));
    }
  });
});

test.describe("account lockout", () => {
  test("five wrong passwords lock a throwaway account: the right password is then refused with the same message, and the audit log records the lock", async ({ as, browser, baseURL }) => {
    const admin = await as("admin");
    const suffix = unique();
    const email = `e2e.lockout.${suffix}@e2e.medpilot.local`;
    const password = `E2e-${suffix}-Pass!`;
    await createUser(admin, { role: "Student", name: `E2E Lockout ${suffix}`, email, password });
    await expect(admin.getByText(/created|success/i).first()).toBeVisible({ timeout: 20_000 });

    const context = await browser.newContext({ baseURL });
    const attempt = async (pw) => {
      const response = await context.request.post("/api/auth/login", { data: { email, password: pw } });
      return { status: response.status(), message: (await response.json().catch(() => ({}))).message };
    };
    for (let i = 0; i < 5; i += 1) expect((await attempt(`wrong-password-${i}`)).status).toBe(401);

    // locked: the correct password fails too, and nothing in the answer says why (so it does not reveal that the account exists)
    const locked = await attempt(password);
    const wrong = await attempt("another-wrong-password");
    expect(locked.status).toBe(401);
    expect(locked.message).toBe(wrong.message);
    await context.close();

    const lab = await as("labadmin");
    await lab.goto("/admin/audit-log");
    await lab.getByLabel("Action").selectOption("LOGIN_LOCKED");
    await lab.getByRole("button", { name: "Apply filters" }).click();
    await expect(lab.getByRole("cell", { name: "LOGIN LOCKED" }).first()).toBeVisible();
  });
});
