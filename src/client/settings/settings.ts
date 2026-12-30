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
	/** Plik ustawień jest otwarty i ma niezapisane zmiany. */
	hasUnsavedChanges(resource: URI): boolean;
	/** Następne klawisze poczekają na wynik zmiany, bo mogą od niej zależeć. */
	navigate<T>(change: Promise<T>): Promise<T>;
	reportError(message: string): void;
}

/** Ustawienia z jednego pliku. */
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
 * Ustawienia programu: domyślne, na nich użytkownika, a na nich otwartego projektu. Łączenie warstw i wartości dla języków
 * są z VS Code. To ta część `IConfigurationService`, której używają wczytane moduły.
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
			// Wbudowane rozszerzenia podają wartości domyślne dla języków, np. wcięcia w YAML.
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

	/** Wczytuje ustawienia użytkownika. */
	load(): Promise<void> {
		return this.user.file.load();
	}

	/** Wczytuje ustawienia otwartego katalogu w miejsce poprzedniego. */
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

	/** Wartość ustawienia, także dla plików w podanym języku. Wyniku nie wolno zmieniać. */
	read<K extends keyof SettingValues>(key: K, language?: string): SettingValues[K] {
		return this.getValue(key, { overrideIdentifier: language }) as SettingValues[K];
	}

	/** Dla modułów VS Code. Bez sekcji zwraca wszystkie ustawienia. */
	getValue(section?: string | IConfigurationOverrides, overrides?: IConfigurationOverrides): unknown {
		return typeof section === 'string'
			? this.configuration.getValue(section, overrides ?? {}, undefined)
			: this.configuration.getValue(undefined, section ?? overrides ?? {}, undefined);
	}

	/** Zmienia ustawienie tam, gdzie zmiana będzie widoczna: w projekcie, jeśli to on je ustawia, a inaczej u użytkownika. */
	updateValue(key: string, value: unknown): Promise<void> {
		const layer = this.project.value?.model.getValue(key) === undefined ? this.user : this.project.value,
			write = this.writing.then(() => this.write(layer, key, value));
		this.writing = write.catch(() => undefined);
		return this.host.navigate(write);
	}

	/** Plik do otwarcia na karcie. Tworzy go, jeśli go nie ma. Bez katalogu nie ma ustawień projektu. */
	async ensureFile(owner: SettingsOwner): Promise<URI | undefined> {
		const layer = owner === 'user' ? this.user : this.project.value;
		await layer?.file.ensureExists(EMPTY_SETTINGS_FILE);
		return layer?.resource;
	}

	/** Opcje edytora dla plików w podanym języku. */
	editorOptions(language: string): IEditorOptions {
		return this.getValue('editor', { overrideIdentifier: language }) as IEditorOptions;
	}

	private async write({ resource, file }: SettingsLayer, key: string, value: unknown): Promise<void> {
		if (this.host.hasUnsavedChanges(resource)) {
			throw new Error('Unable to write into settings.json because the file has unsaved changes. Please save it and try again.');
		}
		const { text, version } = await readTextFile(resource, this.host.files, MAX_SETTINGS_FILE_BYTES);
		// Wersja chroni przed nadpisaniem zmiany, którą ktoś zapisał między odczytem a zapisem.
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
