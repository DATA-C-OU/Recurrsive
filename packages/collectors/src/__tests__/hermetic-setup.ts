// Tests must never depend on ambient credentials: a developer's or CI runner's
// tokens would otherwise make collectors call live APIs.
for (const key of Object.keys(process.env)) {
  if (/(_TOKEN|_API_KEY|_SECRET)$/.test(key) || key === 'GH_TOKEN') {
    delete process.env[key];
  }
}
