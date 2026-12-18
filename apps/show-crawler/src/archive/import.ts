import { pathToFileURL } from 'node:url';
import { loadConfig, loadEnvFile } from '../config';
import { runArchiveImport } from './run';

export interface ArchiveImportOptions {
  /** Pasta com `caes.json` e `resultados_AAAA.json`. */
  dir?: string;
  dryRun?: boolean;
  /** Relê mesmo o arquivo que não mudou desde a última carga. */
  force?: boolean;
  /**
   * Repete a leitura enquanto arquivos novos ainda estão sendo gravados.
   * A coleta diária não usa isto: chama `run()` uma vez, no fim.
   */
  watch?: boolean;
  intervalMs?: number;
}

/**
 * Grava no Supabase o arquivo local da raça.
 * O coletor chama este método uma vez, ao terminar o dia.
 */
export class ArchiveImport {
  static async run(options: ArchiveImportOptions = {}): Promise<number> {
    loadEnvFile();
    return runArchiveImport({
      config: loadConfig(),
      dir: options.dir,
      dryRun: options.dryRun,
      force: options.force,
      watch: options.watch,
      intervalMs: options.intervalMs,
    });
  }
}

const invoked = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (invoked) {
  ArchiveImport.run()
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
