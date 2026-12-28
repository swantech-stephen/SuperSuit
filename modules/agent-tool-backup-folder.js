// Agent tool for backups on a schedule (#1488): when the last backup to the folder was, and making one now, with
// the same function as the settings window's "Back up now"
(function () {
  AgentTools.register({
    name: "case_backups",
    description: "Backups of this matter to a folder on this computer: whether scheduled backups are on, where they go, how often, when the last full backup (the case and its original files) was made and which are kept. now: true makes a backup now. It doesn't change the case.",
    parameters: { type: "object", properties: {
      now: { type: "boolean", description: "Make a full backup into the folder now" } } },
    edits: false,
    guide: "case_backups says when this matter was last backed up to the computer's backup folder; now: true makes a backup.",
    run: async (args, ctx) => {
      const info = await loadBackupFolder();
      if (!info || !info.allowed) return ctx.fail("Backups to a folder work only on the computer SuperSuit runs on.");
      const matter = backupMatterName();
      if (!info.on) return { result: { on: false, note: "Backups to a folder are off. A person turns them on in File → Backups to a folder. File → Download full backup makes one by hand." } };
      const view = () => ({ on: true, folder: backupFolderState.info.path, every: info.every, keep: info.keep, status: BackupSchedule.status(backupFolderState.info, backupFolderState.info.files, matter), backups: BackupSchedule.ofMatter(backupFolderState.info.files, matter).map(f => ({ name: f.name, made: new Date(f.modified).toISOString(), megabytes: Number((f.size / 1048576).toFixed(1)) })) });
      if (!(args && args.now)) return { result: view() };
      const out = await backupToFolderNow({ quiet: true });
      if (out.error) return ctx.fail(out.error);
      return { result: { ...view(), saved: out.saved, originals: out.originals, missingOriginals: out.missing, removed: out.removed }, step: { text: "Backed the matter up to the folder" } };
    }
  });
})();
