"""
RoomCanvas AI — Codebase Exporter for LLM Reference
Exports clean, relevant source and configuration files into formatted text dumps
for LLM context windows, omitting secrets, binary assets, lockfiles, and caches.
"""

import os
from pathlib import Path

# Directories completely excluded from traversal
IGNORE_DIRS = {
    # Dependencies & Virtualenvs
    "node_modules", "venv", ".venv", "env",
    # Version control & Tooling caches
    ".git", ".vscode", ".idea", ".gemini", ".agents", ".aider", ".cursor",
    # Build & Distribution artifacts
    "dist", "build", ".next", ".turbo", ".vite",
    # Test & Python caches
    "__pycache__", ".pytest_cache", "coverage", "htmlcov", ".mypy_cache", ".ruff_cache",
    # Non-essential folders for LLM reference (tests, migrations, scratch scripts, static public assets)
    "tests", "migrations", "scripts", "public",
    # Runtime & Local data
    "storage", "logs", "credentials", "branding", ".cache", "tmp", "temp"
}

# Binary and non-code file extensions to omit
EXCLUDED_EXTENSIONS = {
    # Images & Media
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".bmp", ".tiff",
    ".mp4", ".mp3", ".wav", ".mov", ".avi",
    # Fonts
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    # Archives & Binaries
    ".zip", ".tar", ".gz", ".7z", ".rar", ".pdf", ".exe", ".dll", ".so", ".dylib",
    # Compiled Python & Bytecode
    ".pyc", ".pyo", ".pyd",
    # Databases & SQLite
    ".db", ".sqlite", ".sqlite3", ".db-shm", ".db-wal",
    # Source maps & minified files
    ".map"
}

# Specific filenames to always ignore
EXCLUDED_FILENAMES = {
    # Lockfiles (huge token waste for LLMs)
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb",
    # OS files
    ".DS_Store", "Thumbs.db", "desktop.ini",
    # Prior exports
    "Backend.txt", "Frontend.txt", "export_output.txt", "code_export.txt", "full_audit_out.txt", "Codebase_Reference.txt",
    # Scratch migration, database inspection, and test helper scripts
    "inspect_neon.py", "migrate.py", "migrate_defaults.py", "migrate_models.py", "migrate_sqlite.py",
    "neon_sync.sql", "test_imports.py", "generate-icons.js", "postcss.config.js",
    ".prettierrc", ".eslintrc.cjs", "alembic.ini", "pytest.ini", "requirements-dev.txt",
    "render.env", "vercel.env", "roomcanvas.log", "polish.md",
    # Backend measurement/calibration (nice-to-have but not core AI flow)
    "calibration.py", "reference_objects.py", "vanishing_point.py", "measure.py",
    # Static legal/marketing/boilerplate pages & types (unnecessary for architecture reference)
    "AboutPage.tsx", "TermsPage.tsx", "PrivacyPage.tsx", "ContactPage.tsx",
    "ForgotPasswordPage.tsx", "ResetPasswordPage.tsx", "AuthActionPage.tsx", "NotFoundPage.tsx",
    "SharedDesignPage.tsx",  # Simple sharing page, not core functionality
    "declarations.d.ts", "vite-env.d.ts",
    # Build/config files with minimal LLM value
    ".npmrc", "vercel.json", "index.html",
    # Utility files that are self-explanatory or low-value for LLMs
    "ScrollToTop.tsx", "ids.ts", "cropImage.ts", "useClickOutside.ts", "useDebounce.ts", 
    "useMediaQuery.ts", "useFeature.ts", "arMath.ts", "usePasswordStrength.ts", "logger.ts",
    # Simple wrappers/primitives with no business logic
    "Card.tsx", "Skeleton.tsx", "Toggle.tsx", "Tooltip.tsx", "ResponsiveImage.tsx",
    # Auth layout pages (boilerplate)
    "AuthLayout.tsx", "SetupLayout.tsx",
    # Deployment/environment configs (not code architecture)
    "render.yaml", "start-all.bat",
    # CSS files (design tokens can be referenced but not needed in full)
    "tokens.css", "CommandPalette.css"
}

# Explicitly allowed root files to share in reference exports (minimal deployment/meta files)
SHARED_ROOT_FILES = {
    "README.md", ".gitignore", "LICENSE"
}

def is_secret_file(filename: str) -> bool:
    """Returns True if the file appears to be a secret/credentials/env file."""
    name_lower = filename.lower()
    
    # Safe example files
    if name_lower.endswith(".env.example") or name_lower == ".env.example":
        return False
        
    # Any other .env or credential file
    if name_lower == ".env" or name_lower.startswith(".env.") or name_lower.endswith(".env"):
        return True
    if "firebase-admin" in name_lower or "service-account" in name_lower or "credentials" in name_lower:
        return True
    if name_lower.endswith((".pem", ".key", ".pfx", ".cert")):
        return True
        
    return False

def get_project_files():
    """Returns a sorted list of relative paths for all relevant project files."""
    files = []
    project_root = Path(__file__).parent.resolve()

    for root, dirs, filenames in os.walk(project_root):
        # Prune ignored directories in-place
        dirs[:] = [d for d in dirs if d not in IGNORE_DIRS and not d.startswith(".pytest")]

        for name in filenames:
            file_path = Path(root) / name
            
            # Check ignored directories in full path
            if any(part in IGNORE_DIRS for part in file_path.parts):
                continue
                
            # Exclude specific files & secrets
            if name in EXCLUDED_FILENAMES or is_secret_file(name):
                continue
                
            # Exclude binary / media / font extensions
            if file_path.suffix.lower() in EXCLUDED_EXTENSIONS:
                continue

            # Exclude trivial/empty __init__.py files (< 40 bytes)
            if name == "__init__.py":
                try:
                    if file_path.stat().st_size < 40:
                        continue
                except OSError:
                    pass

            try:
                rel_path = str(file_path.relative_to(project_root)).replace("\\", "/")
                files.append(rel_path)
            except ValueError:
                pass

    return sorted(files)

def is_backend_file(rel_path: str) -> bool:
    parts = rel_path.split("/")
    if parts[0] == "backend":
        return True
    if len(parts) == 1 and parts[0] in SHARED_ROOT_FILES:
        return True
    return False

def is_frontend_file(rel_path: str) -> bool:
    parts = rel_path.split("/")
    if parts[0] == "frontend":
        return True
    if len(parts) == 1 and parts[0] in ("README.md", ".gitignore", "start-all.bat"):
        return True
    return False

def build_tree(files):
    tree = {}
    for f in files:
        parts = Path(f).parts
        current = tree
        for part in parts[:-1]:
            current = current.setdefault(part, {})
        current[parts[-1]] = None
    return tree

def print_tree(tree, indent=""):
    output = ""
    items = sorted(tree.items(), key=lambda x: (x[1] is None, x[0]))
    for k, v in items:
        if v is None:
            output += f"{indent}{k}\n"
        else:
            output += f"{indent}{k}/\n"
            output += print_tree(v, indent + "    ")
    return output

def format_size(size_bytes: int) -> str:
    if size_bytes < 1024:
        return f"{size_bytes} B"
    elif size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    else:
        return f"{size_bytes / (1024 * 1024):.1f} MB"

def write_export(output_filename: str, filter_fn, all_files):
    relevant_files = [f for f in all_files if filter_fn(f)]
    if not relevant_files:
        print(f"No files matched for {output_filename}")
        return

    project_root = Path(__file__).parent.resolve()
    total_bytes = 0
    exported_count = 0

    with open(output_filename, "w", encoding="utf-8") as outfile:
        outfile.write("=" * 80 + "\n")
        outfile.write(f"ROOMCANVAS AI — CODEBASE EXPORT: {output_filename}\n")
        outfile.write(f"Total Files: {len(relevant_files)}\n")
        outfile.write("=" * 80 + "\n\n")

        outfile.write("DIRECTORY TREE:\n")
        outfile.write("-" * 80 + "\n")
        tree = build_tree(relevant_files)
        outfile.write(print_tree(tree))
        outfile.write("\n\n")

        outfile.write("=" * 80 + "\n")
        outfile.write("FILE CONTENTS:\n")
        outfile.write("=" * 80 + "\n\n")

        for rel_path in relevant_files:
            file_path = project_root / rel_path

            try:
                size = file_path.stat().st_size
                size_str = format_size(size)
            except OSError:
                size = 0
                size_str = "Unknown"

            outfile.write(f"\n\n{'=' * 80}\n")
            outfile.write(f"FILE: {rel_path} ({size_str})\n")
            outfile.write(f"{'=' * 80}\n\n")

            if size > 1_000_000:
                outfile.write(f"[Skipped: File larger than 1 MB ({size_str})]\n")
                continue

            try:
                with open(file_path, "r", encoding="utf-8") as infile:
                    content = infile.read()
                    outfile.write(content)
                    total_bytes += len(content.encode("utf-8"))
                    exported_count += 1
            except UnicodeDecodeError:
                outfile.write("[Skipped: Non-UTF-8 file]\n")
            except Exception as e:
                outfile.write(f"[Could not read file: {e}]\n")

    print(f"Exported {exported_count} files to {output_filename} ({format_size(total_bytes)})")

def main():
    files = get_project_files()
    if not files:
        print("No files found to export.")
        return

    print(f"Found {len(files)} total candidate files for LLM reference.")
    write_export("Backend.txt", is_backend_file, files)
    write_export("Frontend.txt", is_frontend_file, files)

if __name__ == "__main__":
    main()
