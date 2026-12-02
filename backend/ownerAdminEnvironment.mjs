const TESTING_ORIGIN = "https://safaqat-testing.pages.dev";

export function ownerTestFixturesEnabled(env) {
  return env?.OWNER_TEST_FIXTURES_ENABLED === "true" && env?.APP_ORIGIN === TESTING_ORIGIN;
}
