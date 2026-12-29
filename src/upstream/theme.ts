export { ThemeTypeSelector } from 'vs/platform/theme/common/theme.js';
export type { IExtensionResourceLoaderService } from 'vs/platform/extensionResourceLoader/common/extensionResourceLoader.js';
export { ColorThemeData } from 'vs/workbench/services/themes/common/colorThemeData.js';
export type { ExtensionData, IThemeExtensionPoint } from 'vs/workbench/services/themes/common/workbenchThemeService.js';
// Rejestrują domyślne kolory, których motyw nie podaje.
import 'vs/editor/common/core/editorColorRegistry.js';
import 'vs/workbench/common/theme.js';
import 'vs/workbench/contrib/terminal/common/terminalColorRegistry.js';
