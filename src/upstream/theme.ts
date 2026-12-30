export { isHighContrast } from 'vs/platform/theme/common/theme.js';
export type { IExtensionResourceLoaderService } from 'vs/platform/extensionResourceLoader/common/extensionResourceLoader.js';
export { ColorThemeData } from 'vs/workbench/services/themes/common/colorThemeData.js';
export type { ExtensionData, IThemeExtensionPoint } from 'vs/workbench/services/themes/common/workbenchThemeService.js';
// They register the default colors that a theme does not give.
import 'vs/editor/common/core/editorColorRegistry.js';
import 'vs/workbench/common/theme.js';
import 'vs/workbench/contrib/terminal/common/terminalColorRegistry.js';
