using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;

internal static class Transactions
{
    static void Check(bool passed, string title)
    {
        if (!passed) throw new Exception(title);
        Console.WriteLine("PASS " + title);
    }

    static string[] Keys = { "rooms", "memos" };
    static RoomBackup.Row Current() { return RoomBackup.Rooms().Single(); }
    static void Report(string step) { Console.WriteLine(step); }

    static void Export(string archive)
    {
        var item = Current();
        SavesPage.WriteNotes(new Dictionary<string,string> { { item.MemoKey, "便携测试" } });
        using (var source = new Migration(Keys))
        {
            source.Rooms = RoomBackup.Prepare(null);
            using (var w = new GameWindow())
                w.LocalProfile(source,false).GetAwaiter().GetResult();
            source.Save(archive);
        }
        File.WriteAllText(archive+".fingerprint", item.fingerprint);
        Check(Migration.Available(archive).OrderBy(s=>s).SequenceEqual(Keys.OrderBy(s=>s)), "source export manifest");
    }

    static void Import(string archive)
    {
        var prior = Current();
        var broken = archive + ".bad.nomadmove";
        File.Copy(archive,broken);
        using (var zip = ZipFile.Open(broken, ZipArchiveMode.Update))
        using (var stream = zip.GetEntry("memos").Open()) stream.WriteByte(0);
        bool refused = false;
        using (var invalid = new Migration(Keys))
        {
            try { invalid.Load(broken,true); }
            catch (InvalidDataException) { refused = true; }
            catch (IOException) { refused = true; }
        }
        Check(refused && Current().fingerprint == prior.fingerprint, "damaged transfer refused without writes");
        using (var stale = RoomBackup.Prepare(null))
        using (var incoming = new Migration(Keys))
        {
            stale.Preview();
            incoming.Load(archive,true);
            var db = incoming.Rooms;
            db.Preview();
            var id = db.TrialList().Single()[0];
            Check(id != prior.id && db.Trial(id).Length != 0 && Current().fingerprint == prior.fingerprint, "trial leaves destination intact");
            db.CheckRestore(null, new Preparation(Report));
            db.Install(Report);
            db.RecordRestore("");
            Check(Current().fingerprint == File.ReadAllText(archive+".fingerprint"), "restored source room fingerprint");
            bool changed = false;
            try { stale.CheckRestore(null, new Preparation(Report)); }
            catch (IOException) { changed = true; }
            Check(changed, "stale preview refused after target change");
            using (var w = new GameWindow())
            {
                w.LocalProfile(incoming,true,true).GetAwaiter().GetResult();
                w.LocalProfile(incoming,true).GetAwaiter().GetResult();
            }
            Check(SavesPage.Notes()[Current().MemoKey] == "便携测试", "imported room memo");
        }
        string scope;
        var backup = RoomBackup.LastRestore(out scope);
        Check(backup != null && scope == "", "pre-restore safety copy");
        using (var restore = RoomBackup.Prepare(backup.FullName))
        {
            restore.Preview();
            restore.CheckRestore(null,new Preparation(Report));
            restore.Install(Report);
            restore.RecordRestore("");
        }
        Check(Current().fingerprint == prior.fingerprint && !File.Exists(RoomBackup.Pending), "undo restored destination");
    }

    static void Upgrade(string path)
    {
        string original = Current().fingerprint;
        foreach (string category in new[]{"full","upgrade","game"}) {
            string folder = Path.Combine(Program.Root, "安装包", category=="game" ? "游戏原包" : "Windows客户端");
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "nomad-city-windows-"+category+".zip"),"test");
        }
        var history = ArchiveItem.Scan(Program.Root).Where(i => i.Kind=="安装包").ToArray();
        Check(history.Length == 3 && history.Select(i=>i.Category).Distinct().Count() == 3 &&
            history.All(i=>i.VersionLabel=="便携版" && i.Locked), "portable history categories and protection");
        string pin = Path.Combine(Program.Game,"before-update.txt");
        File.WriteAllText(pin,"old");
        var bad = Path.Combine(Program.Root, "wrong-release.zip");
        using (var zip = ZipFile.Open(bad,ZipArchiveMode.Create)) zip.CreateEntry("Other/launcher.mjs");
        bool rejected = false;
        try { GameUpdate.Inspect(bad); }
        catch (InvalidDataException) { rejected = true; }
        Check(rejected && File.Exists(pin), "unrelated game package refused");
        for (int mode = 0; mode < 3; mode++)
        {
            var plan = GameUpdate.Inspect(path);
            plan.PrepareAsync().GetAwaiter().GetResult();
            plan.ApplyAsync(Report).GetAwaiter().GetResult();
            Check(!File.Exists(pin) && File.Exists(GameUpdate.Marker), "candidate installed with rollback journal");
            if (mode == 0) plan.RollbackAsync().GetAwaiter().GetResult();
            if (mode == 1) Check(GameUpdate.Recover(), "interrupted update auto-recovered");
            if (mode == 2) GameUpdate.Commit();
            plan.ReleaseStage();
            Check(File.Exists(pin) == (mode != 2) && !File.Exists(GameUpdate.Marker) &&
                Current().fingerprint == original, mode == 2 ? "commit preserves save" : "rollback preserves save");
        }
    }

    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            if (!File.Exists(Path.Combine(Program.Root,"isolated-test"))) throw new Exception("Isolated only");
            // No UI pump is needed to transfer the non-browser memo category.
            System.Windows.Forms.WindowsFormsSynchronizationContext.AutoInstall = false;
            Environment.CurrentDirectory = Program.Root;
            Directory.CreateDirectory(Program.Profile);
            if (args[0] == "source") Export(args[1]);
            else if (args[0] == "target") { Import(args[1]); Upgrade(args[2]); }
            else return 2;
            return 0;
        }
        catch (Exception ex) { Console.Error.WriteLine(ex); return 1; }
    }
}
