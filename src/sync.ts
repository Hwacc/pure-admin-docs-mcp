import { simpleGit } from "simple-git";
import fs from "node:fs";
import path from "node:path";
import type { SyncResult } from "./types.js";

export class DocsSyncer {
  private repoUrl: string | null = null;
  private branch: string = "master";
  private localPath: string;

  constructor(cachePath: string) {
    this.localPath = cachePath;
  }

  getLocalPath(): string {
    return this.localPath;
  }

  getRepoUrl(): string | null {
    return this.repoUrl;
  }

  private async isCloned(): Promise<boolean> {
    try {
      const gitDir = path.join(this.localPath, ".git");
      return fs.existsSync(gitDir);
    } catch {
      return false;
    }
  }

  async sync(repoUrl?: string, branch?: string): Promise<SyncResult> {
    if (repoUrl) {
      this.repoUrl = repoUrl;
    }
    if (branch) {
      this.branch = branch;
    }

    if (!this.repoUrl) {
      return {
        success: false,
        message:
          "No repository URL configured. Please provide repo_url parameter.",
      };
    }

    try {
      if (!fs.existsSync(this.localPath)) {
        fs.mkdirSync(this.localPath, { recursive: true });
      }

      if (await this.isCloned()) {
        const git = simpleGit(this.localPath);
        await git.fetch("origin", this.branch);
        await git.reset(["--hard", `origin/${this.branch}`]);

        return {
          success: true,
          message: `Updated repository from ${this.repoUrl} (branch: ${this.branch})`,
        };
      } else {
        const git = simpleGit();
        await git.clone(this.repoUrl, this.localPath, [
          "--branch",
          this.branch,
          "--depth",
          "1",
        ]);

        return {
          success: true,
          message: `Cloned repository from ${this.repoUrl} (branch: ${this.branch})`,
        };
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        success: false,
        message: `Sync failed: ${msg}`,
      };
    }
  }
}
