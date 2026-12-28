// Import this first, then load the .ts sources with `await import()`: a static import would be resolved too early.
import { register } from 'node:module';

register('./ts-hooks.mjs', import.meta.url);
