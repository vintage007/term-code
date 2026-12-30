import {
	ConfigurationTarget,
	Disposable,
	Emitter,
	MutableDisposable,
	NullLogService,
	URI,
	type IConfigurationChangeEvent,
	type IEditorOptions,
} from '../../upstream/editor.js';
import { VSBuffer, type IFileService } from '../../upstream/remote.js';
import {
	Configuration,
	ConfigurationChangeEvent,
	ConfigurationModel,
	DefaultConfiguration,
	ResourceMap,
	type IConfigurationOverrides,
} from '../../upstream/settings.js';
import { MAX_SETTINGS_FILE_BYTES } from '../../shared/limits.js';
import { readTextFile } from '../editor/document.js';
import { describeProblems, WatchedFile } from '../files/watchedFile.js';
import type { SettingValues } from './schema.js';
import { changeSetting, EMPTY_SETTINGS_FILE, parseSettings, type SettingsOwner } from './settingsFile.js';

const PROJECT_SETTINGS = '.vscode/settings.json';

export interface SettingsHost {
	readonly files: IFileService;
	/** The settings file is open and has unsaved changes. */
	hasUnsavedChanges(resource: URI): boolean;
	/** The following keys wait for the result of the change, because they may depend on it. */
	navigate<T>(change: Promise<T>): Promise<T>;
	reportError(message: string): void;
}

/** Settings from one file. */
class SettingsLayer extends Disposable {
	readonly file: WatchedFile;
	model = ConfigurationModel.createEmptyModel(new NullLogService());

	constructor(
		readonly resource: URI,
		name: string,
		owner: SettingsOwner,
		host: SettingsHost,
		didChange: () => void,
	) {
		super();
		this.file = this._register(new WatchedFile(resource, name, host.files, message => host.reportError(message)));
		this._register(
			this.file.onDidChange(text => {
				const { model, problems } = parseSettings(text, owner),
					problem = describeProblems(name, problems);
				this.model = model;
				didChange();
				if (problem !== undefined) {
					host.reportError(problem);
				}
			}),
		);
	}
}

/**
 * The program's settings: the defaults, on top of them the user's, and on top of those the open project's. Merging the layers and values
 * for languages are from VS Code. This is the part of `IConfigurationService` that the loaded modules use.
 */
export class Settings extends Disposable {
	private readonly log = new NullLogService();
	private readonly defaults = this._register(new DefaultConfiguration(this.log));
	private readonly configuration: Configuration;
	private readonly user: SettingsLayer;
	private readonly project = this._register(new MutableDisposable<SettingsLayer>());
	private writing: Promise<void> = Promise.resolve();
	private readonly didChange = this._register(new Emitter<IConfigurationChangeEvent>());
	readonly onDidChangeConfiguration = this.didChange.event;

	constructor(
		userFile: URI,
		private readonly host: SettingsHost,
	) {
		super();
		const empty = (): ConfigurationModel => ConfigurationModel.createEmptyModel(this.log),
			perFolder = (): ResourceMap<ConfigurationModel> => new ResourceMap<ConfigurationModel>();
		void this.defaults.initialize();
		this.configuration = new Configuration(
			this.defaults.configurationModel,
			empty(),
			empty(),
			empty(),
			empty(),
			empty(),
			perFolder(),
			empty(),
			perFolder(),
			this.log,
		);
		this._register(
			// The built-in extensions give default values for languages, e.g. indentation in YAML.
			this.defaults.onDidChangeConfiguration(({ defaults, properties }) =>
				this.update(ConfigurationTarget.DEFAULT, () => this.configuration.compareAndUpdateDefaultConfiguration(defaults, properties)),
			),
		);
		this.user = this._register(
			new SettingsLayer(userFile, 'settings.json', 'user', host, () =>
				this.update(ConfigurationTarget.USER, () => this.configuration.compareAndUpdateLocalUserConfiguration(this.user.model)),
			),
		);
	}

	/** Loads the user's settings. */
	load(): Promise<void> {
		return this.user.file.load();
	}

	/** Loads the settings of the open folder in place of the previous one. */
	async setFolder(folder: URI | undefined): Promise<void> {
		const layer =
			folder &&
			new SettingsLayer(URI.joinPath(folder, PROJECT_SETTINGS), PROJECT_SETTINGS, 'project', this.host, () =>
				this.updateProject(layer!.model),
			);
		this.project.value = layer;
		this.updateProject(ConfigurationModel.createEmptyModel(this.log));
		await layer?.file.load();
	}

	/** The value of a setting, also for files in the given language. The result must not be changed. */
	read<K extends keyof SettingValues>(key: K, language?: string): SettingValues[K] {
		return this.getValue(key, { overrideIdentifier: language }) as SettingValues[K];
	}

	/** For VS Code modules. Without a section returns all settings. */
	getValue(section?: string | IConfigurationOverrides, overrides?: IConfigurationOverrides): unknown {
		return typeof section === 'string'
			? this.configuration.getValue(section, overrides ?? {}, undefined)
			: this.configuration.getValue(undefined, section ?? overrides ?? {}, undefined);
	}

	/** Changes a setting where the change will be visible: in the project if the project sets it, and otherwise in the user's file. */
	updateValue(key: string, value: unknown): Promise<void> {
		const layer = this.project.value?.model.getValue(key) === undefined ? this.user : this.project.value,
			write = this.writing.then(() => this.write(layer, key, value));
		this.writing = write.catch(() => undefined);
		return this.host.navigate(write);
	}

	/** The file to open on a tab. Creates it if it does not exist. Without a folder there are no project settings. */
	async ensureFile(owner: SettingsOwner): Promise<URI | undefined> {
		const layer = owner === 'user' ? this.user : this.project.value;
		await layer?.file.ensureExists(EMPTY_SETTINGS_FILE);
		return layer?.resource;
	}

	/** Editor options for files in the given language. */
	editorOptions(language: string): IEditorOptions {
		return this.getValue('editor', { overrideIdentifier: language }) as IEditorOptions;
	}

	private async write({ resource, file }: SettingsLayer, key: string, value: unknown): Promise<void> {
		if (this.host.hasUnsavedChanges(resource)) {
			throw new Error('Unable to write into settings.json because the file has unsaved changes. Please save it and try again.');
		}
		const { text, version } = await readTextFile(resource, this.host.files, MAX_SETTINGS_FILE_BYTES);
		// The version prevents overwriting a change that someone saved between the read and the write.
		await this.host.files.writeFile(resource, VSBuffer.fromString(changeSetting(text, key, value)), version);
		await file.load();
	}

	private updateProject(model: ConfigurationModel): void {
		this.update(ConfigurationTarget.WORKSPACE, () => this.configuration.compareAndUpdateWorkspaceConfiguration(model));
	}

	private update(source: ConfigurationTarget, change: () => ReturnType<Configuration['compareAndUpdateLocalUserConfiguration']>): void {
		const previous = this.configuration.toData(),
			changed = change();
		if (changed.keys.length) {
			const event = new ConfigurationChangeEvent(changed, { data: previous }, this.configuration, undefined, this.log);
			event.source = source;
			this.didChange.fire(event);
		}
	}
}
