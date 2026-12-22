// The mouse's logic without Logitech's library: `dotnet run --project devices/logi/tests`.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using Loupedeck.ClaudeDeckPlugin;

var failed = 0;
void Test(String name, Action<Bench> run)
{
    using var bench = new Bench();
    try
    {
        run(bench);
        Console.WriteLine($"ok   {name}");
    }
    catch (Exception e)
    {
        failed++;
        Console.WriteLine($"FAIL {name}\n     {e.Message}");
    }
}
void Same(Object expected, Object actual)
{
    if (!Equals(expected, actual)) throw new Exception($"expected {expected}, was {actual}");
}

const String Bash = """{"id":"p1","kind":"permission","tool":"Bash","text":"ls"}""";

Test("a permission is allowed once, and only after it could be read", b =>
{
    b.Chat("a", "working");
    b.Look();
    b.Chat("a", "waiting", Bash);
    Same("needsYou", String.Join(",", b.Look()));
    Same("Allow\nBash · site", b.Label("allow"));
    Same("Always allow", b.Label("always"));
    Same("–", b.Label("answer1"));
    Same(false, b.Press("allow"));
    b.Now += 1_300;
    Same(false, b.Press("always"));
    Same(true, b.Press("allow"));
    Same(false, b.Press("allow"));
    Same("Sent", b.Label("deny"));
    Same("""{"askId":"p1","value":"allow","at":101300}""", b.Orders().Single());
    Same("", String.Join(",", b.Look()));
});

Test("another ask in its place has to be read anew", b =>
{
    b.Chat("a", "waiting", Bash);
    b.Look();
    b.Now += 2_000;
    b.Chat("a", "waiting", Bash.Replace("p1", "p2"));
    b.Look();
    Same(false, b.Press("allow"));
});

Test("two questions, the second with several choices, go out as one answer", b =>
{
    b.Chat("a", "waiting", """{"id":"q1","kind":"question","tool":"AskUserQuestion","text":"","questions":[{"question":"Tea?","options":[{"label":"Yes"},{"label":"No"}]},{"question":"With?","isMulti":true,"options":[{"label":"Milk"},{"label":"Sugar"},{"label":"Ice"}]}]}""");
    b.Look();
    b.Now += 1_300;
    Same("Yes", b.Label("answer1"));
    Same("–", b.Label("answer3"));
    Same(false, b.Press("deny"));
    Same(false, b.Press("answer3"));
    Same(true, b.Press("answer2"));
    Same("Milk", b.Label("answer1"));
    b.Now += 1_300;
    Same(false, b.Press("allow"));
    b.Press("answer1");
    b.Press("answer3");
    Same("✓ Ice", b.Label("answer3"));
    Same("Done", b.Label("allow"));
    b.Press("allow");
    Same("""["No",["Milk","Ice"]]""", (String)JsonNode.Parse(b.Orders().Single())["value"]);
});

Test("a suggested answer becomes the next prompt", b =>
{
    b.Chat("a", "done", null, """{"id":"r1","text":"Merge?","options":["Merge","Not now"]}""");
    b.Look();
    b.Now += 1_300;
    Same(false, b.Press("allow"));
    b.Press("answer1");
    Same("""{"do":"prompt","text":"Merge","replyId":"r1","at":101300}""", b.Orders().Single());
});

Test("signals: done after a long turn, failed, and none for what stood there at the start", b =>
{
    b.Chat("a", "waiting", Bash);
    Same("", String.Join(",", b.Look()));
    b.Chat("a", "working");
    b.Look();
    b.Now += 5_000;
    b.Chat("a", "done");
    Same("", String.Join(",", b.Look()));
    b.Chat("a", "working");
    b.Look();
    b.Now += 25_000;
    b.Chat("a", "done");
    Same("done", String.Join(",", b.Look()));
    b.Chat("a", "failed");
    Same("failed", String.Join(",", b.Look()));
    // Only the app can answer it: felt all the same.
    b.Chat("a", "waiting");
    Same("needsYou", String.Join(",", b.Look()));
});

Test("Stop goes to the chat at work; silent, foreign and broken files are no chats", b =>
{
    b.Chat("a", "done");
    b.Look();
    Same(false, b.Press("stop"));
    b.Chat("b", "working");
    b.Chat("old", "working", beat: 1);
    b.Raw("half.json", "{\"v\":1,");
    b.Raw("list.json", "[]");
    b.Raw("evil.json", """{"v":1,"id":"../x","beat":100000,"state":"working","asks":[]}""");
    b.Look();
    Same(true, b.Press("stop"));
    Same("b", b.OrderedChats().Single());
});

Test("a chat caught in the middle of a write keeps what was chosen; deleted, it goes", b =>
{
    b.Chat("a", "waiting", Bash);
    b.Look();
    b.Now += 1_300;
    b.Raw("a.json", "{\"v\":1,");
    Same("", String.Join(",", b.Look()));
    Same(true, b.Press("allow"));
    b.Drop("a.json");
    b.Look();
    Same("–", b.Label("answer1"));
    Same("Allow", b.Label("allow"));
});

Test("the language is the person's, else the computer's", b =>
{
    Same("fr", b.Language("fr"));
    b.Raw("../config.json", "{\"language\":\"de\"}");
    Same("de", b.Language("fr"));
    b.Raw("../config.json", "{\"autoSwitch\":true}");
    Same("fr", b.Language("fr"));
    b.Raw("../config.json", "[1");
    Same("fr", b.Language("fr"));
});

Console.WriteLine(failed == 0 ? "all passed" : $"{failed} failed");
return failed == 0 ? 0 : 1;

sealed class Bench : IDisposable
{
    private readonly String _root = Directory.CreateTempSubdirectory("deck-").FullName;
    private readonly Desk _desk;
    public Int64 Now = 100_000;

    public Bench()
    {
        var folder = new ChatFolder(this._root);
        folder.Prepare();
        this._desk = new Desk(folder);
    }

    public void Raw(String name, String text) => File.WriteAllText(Path.Combine(this._root, "sessions", name), text);
    public void Chat(String id, String state, String ask = null, String reply = null, Int64? beat = null) =>
        this.Raw($"{id}.json", $$"""{"v":1,"id":"{{id}}","title":"site","state":"{{state}}","at":1,"beat":{{beat ?? this.Now}},"isOpen":true,"asks":[{{ask}}]{{(reply == null ? "" : $",\"reply\":{reply}")}}}""");
    public void Drop(String name) => File.Delete(Path.Combine(this._root, "sessions", name));
    public String Language(String fallback) => new ChatFolder(this._root).Language(fallback);
    public List<String> Look() => this._desk.Look(this.Now);
    public String Label(String action) => this._desk.Label(action, this.Now, Words.Of("en"));
    public Boolean Press(String action) => this._desk.Press(action, this.Now);
    public List<String> OrderedChats() => Directory.GetDirectories(Path.Combine(this._root, "inbox")).Select(Path.GetFileName).ToList();
    public List<String> Orders() => Directory.GetFiles(Path.Combine(this._root, "inbox"), "*.json", SearchOption.AllDirectories).OrderBy(f => f).Select(File.ReadAllText).ToList();
    public void Dispose() => Directory.Delete(this._root, true);
}
