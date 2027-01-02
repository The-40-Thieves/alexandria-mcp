// Preload before test modules import the state store, independently of the shell.
process.env.ALEXANDRIA_STATE_DB = ':memory:';
process.env.NODE_ENV = 'test';
