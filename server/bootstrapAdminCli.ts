import 'dotenv/config';
import readline from 'readline';
import { bootstrapSuperAdminFromCli, getBootstrapStatus } from './authService.ts';

function parseArgs(argv: string[]): {
  email?: string;
  password?: string;
  displayName?: string;
  force: boolean;
} {
  let email: string | undefined;
  let password: string | undefined;
  let displayName: string | undefined;
  let force = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--email' && argv[i + 1]) {
      email = argv[++i];
    } else if (arg === '--password' && argv[i + 1]) {
      password = argv[++i];
    } else if (arg === '--name' && argv[i + 1]) {
      displayName = argv[++i];
    } else if (arg === '--force') {
      force = true;
    }
  }

  return {
    email: email || process.env.SUPER_ADMIN_EMAIL,
    password: password || process.env.ADMIN_BOOTSTRAP_PASSWORD || process.env.ADMIN_BOOTSTRAP_SECRET,
    displayName: displayName || process.env.SUPER_ADMIN_NAME,
    force,
  };
}

function promptQuestion(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const status = getBootstrapStatus();

  if (status.adminInitialized && !args.force) {
    console.log(
      `[Traxs CLI] Super Admin sudah terinisialisasi (${status.superAdminEmailHint}). Gunakan --force jika ingin merotasi password Super Admin.`
    );
    process.exit(0);
  }

  let email = args.email?.trim() || '';
  let password = args.password?.trim() || '';
  const displayName = args.displayName?.trim() || 'Super Admin';

  if (!email && process.stdin.isTTY) {
    email = await promptQuestion('Email Super Admin: ');
  }
  if (!password && process.stdin.isTTY) {
    password = await promptQuestion('Password Super Admin (min. 10 karakter): ');
  }

  const result = bootstrapSuperAdminFromCli({
    email,
    password,
    displayName,
    forceReset: args.force,
  });

  if (!result.ok) {
    console.error(`[Traxs CLI] Gagal inisialisasi Super Admin: ${result.error}`);
    process.exit(1);
  }

  console.log(
    `[Traxs CLI] Berhasil ${result.action === 'updated' ? 'memperbarui' : 'menginisialisasi'} Super Admin: ${result.account.email} (id=${result.account.id}).`
  );
  console.log(
    '[Traxs CLI] Anda sekarang dapat masuk melalui tab Masuk Admin di antarmuka web.'
  );
}

void main();
