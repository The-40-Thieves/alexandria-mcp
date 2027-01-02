// Preload before any module opens the state store, including on Windows.
process.env.ALEXANDRIA_STATE_DB = ':memory:';
