const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadEnv } = require("../utils/loadEnv");

describe("loadEnv", () => {
  let dir;
  let file;
  const NAME = "MEDPILOT_LOADENV_PROBE";

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "medpilot-env-"));
    file = path.join(dir, ".env");
    fs.writeFileSync(file, `${NAME}=from-file\n`);
    delete process.env[NAME];
  });

  afterEach(() => {
    delete process.env[NAME];
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("reads the file outside tests", () => {
    const result = loadEnv({ nodeEnv: "development", path: file });
    expect(result.loaded).toBe(true);
    expect(process.env[NAME]).toBe("from-file");
  });

  test("never reads the file under test, whatever it contains", () => {
    const result = loadEnv({ nodeEnv: "test", path: file });
    expect(result).toEqual({ loaded: false, reason: "test environment" });
    expect(process.env[NAME]).toBeUndefined();
  });

  test("a value already in the environment wins over the file", () => {
    process.env[NAME] = "from-shell";
    loadEnv({ nodeEnv: "production", path: file });
    expect(process.env[NAME]).toBe("from-shell");
  });

  test("a missing file is not an error", () => {
    expect(loadEnv({ nodeEnv: "development", path: path.join(dir, "absent.env") }).loaded).toBe(false);
  });

  test("with no options it follows the running environment, which is the test environment here", () => {
    expect(loadEnv().loaded).toBe(false);
    expect(process.env.APP_UTC_OFFSET_MINUTES).toBeUndefined();
  });
});
