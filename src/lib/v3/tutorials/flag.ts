import 'server-only';

/**
 * Off unless this is exactly "true": /tutorials answers 404, its files answer 404 and no menu shows it (runsheet#483).
 * Read per request.
 */
export const tutorialsEnabled = (): boolean => process.env.TUTORIALS_ENABLED === 'true';
