import tauri from './tauri-windows.mjs';
import node from './node-web.mjs';
import python from './python.mjs';
import android from './android.mjs';
export const RECIPES = [tauri, node, python, android];
export const byId = (id) => RECIPES.find((r) => r.id === id);
