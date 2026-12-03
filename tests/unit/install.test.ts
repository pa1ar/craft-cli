import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { prepare } from "../../src/cli/prepare.ts";

const repo = resolve(import.meta.dir, "../..");
const temporary: string[] = [];
function directory() {
  const path = mkdtempSync(join(tmpdir(), "craft install "));
  temporary.push(path);
  return path;
}
function install(...args: string[]) {
  return Bun.spawnSync(["bash", join(repo, "install.sh"), "--skill-only", ...args], { cwd: repo });
}
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe("explicit installer skill registration", () => {
  test("links the full skill into a selected directory with spaces", () => {
    const root = directory();
    const result = install("--skill-dir", root);
    expect(result.exitCode).toBe(0);
    expect(readlinkSync(join(root, "craft-cli"))).toBe(join(repo, "skill"));
    expect(existsSync(join(root, "craft-cli", "references", "skill-library.md"))).toBe(true);
    for (const name of ["craft-writing", "craft-canvas"]) {
      expect(existsSync(join(root, name, "SKILL.md"))).toBe(true);
    }
  });

  test("refreshes a directory symlink without following its target", () => {
    const root = directory();
    const old = join(root, "old");
    mkdirSync(old);
    symlinkSync(old, join(root, "craft-cli"));
    expect(install("--skill-dir", root).exitCode).toBe(0);
    expect(readlinkSync(join(root, "craft-cli"))).toBe(join(repo, "skill"));
    expect(existsSync(join(old, "skill"))).toBe(false);
  });

  test("preserves an existing real skill directory", () => {
    const root = directory();
    const target = join(root, "craft-cli");
    mkdirSync(target);
    writeFileSync(join(target, "SKILL.md"), "custom skill");
    const result = install("--skill-dir", root);
    expect(result.exitCode).toBe(0);
    expect(readFileSync(join(target, "SKILL.md"), "utf8")).toBe("custom skill");
    expect(result.stdout.toString()).toContain("already exists and is not a symlink");
  });

  test("requires a destination instead of choosing a harness", () => {
    expect(install().exitCode).toBe(1);
    expect(install("--skill-dir").exitCode).toBe(1);
    expect(install("--skill-dir", "--help").exitCode).toBe(1);
  });
});

describe("bundled agent skills", () => {
  const skills = { "craft-cli": "skill", "craft-writing": "agent-skills/craft-writing", "craft-canvas": "agent-skills/craft-canvas" };
  for (const [name, folder] of Object.entries(skills)) {
    test(`${name} is small, valid, self-contained and free of private data`, () => {
      const text = readFileSync(join(repo, folder, "SKILL.md"), "utf8");
      const [, front] = text.match(/^---\n([\s\S]*?)\n---\n/)!;
      expect(front).toContain(`name: ${name}\n`);
      expect(front!.match(/description: (.+)/)![1]!.length).toBeLessThanOrEqual(1024);
      expect(text.length).toBeLessThan(8000);
      expect(text).not.toMatch(/pavel|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      for (const [, target] of text.matchAll(/\]\((references\/[^)]+)\)/g)) {
        expect(existsSync(join(repo, folder, target!))).toBe(true);
        expect(readFileSync(join(repo, folder, target!), "utf8")).not.toMatch(/pavel/i);
      }
    });
    test(`${name} shows only commands and flags the CLI accepts`, () => {
      const dir = join(repo, folder);
      const files = [join(dir, "SKILL.md"), ...(name === "craft-cli" ? ["caveats", "reading", "recipes"].map((f) => join(dir, "references", `${f}.md`)) : [])];
      for (const file of files) {
        for (const line of readFileSync(file, "utf8").replace(/\\\n\s*/g, " ").split("\n")) {
          const call = line.match(/(?:^|\| )craft ([a-z].*?)(?:\s{2,}#.*)?$/)?.[1];
          if (!call || line.startsWith("|")) continue;
          const argv = [...call.split(" | ")[0]!.split(" #")[0]!.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
          const end = argv.findIndex((a) => [">", "|", "&&", "||"].includes(a));
          expect(() => prepare(end === -1 ? argv : argv.slice(0, end))).not.toThrow();
        }
      }
    });
  }
});
