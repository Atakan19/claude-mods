namespace Loupedeck.ClaudeDeckPlugin
{
    using System;
    using System.Collections.Generic;
    using System.IO;
    using System.Linq;
    using System.Text.Json;
    using System.Text.Json.Nodes;

    // The folder the chats and the devices share, as the Stream Deck plugin reads it too: `sessions/<chat>.json` is
    // written by the cockpit mod, `inbox/<chat>/` takes the answers. Nothing of Logitech's in here, so it is tested alone.
    public sealed class Question
    {
        public String Text = "";
        public Boolean IsMulti;
        public List<String> Options = new List<String>();
    }

    public sealed class Pending
    {
        public String Id = "";
        // permission, question or reply
        public String Kind = "";
        public String Chat = "";
        public String Title = "";
        public String Tool = "";
        public String ReplyId = "";
        public Boolean CanAlways;
        public List<Question> Questions = new List<Question>();
    }

    public sealed class ChatRow
    {
        public String Id = "";
        public String Title = "";
        public String State = "";
        public Int64 At;
        public Boolean IsOpen;
        public List<Pending> Asks = new List<Pending>();
        public Pending Reply;
    }

    public sealed class ChatFolder
    {
        private const Int64 GoneMs = 35_000;
        private readonly String _root;
        private Int32 _count;
        // A chat caught in the middle of a write stays as it was: gone for one look, it would take the person's choices along.
        private readonly Dictionary<String, String> _last = new Dictionary<String, String>();

        public ChatFolder(String root) => this._root = root;

        public static String Default => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".claude-deck");

        public void Prepare()
        {
            Directory.CreateDirectory(Path.Combine(this._root, "sessions"));
            Directory.CreateDirectory(Path.Combine(this._root, "inbox"));
        }

        // The words' language where the person set one in the settings both devices share.
        public String Language(String fallback)
        {
            try
            {
                return (String)JsonNode.Parse(File.ReadAllText(Path.Combine(this._root, "config.json")))?["language"] ?? fallback;
            }
            catch
            {
                return fallback;
            }
        }

        public List<ChatRow> Read(Int64 now)
        {
            var rows = new List<ChatRow>();
            var folder = Path.Combine(this._root, "sessions");
            if (!Directory.Exists(folder))
            {
                return rows;
            }
            foreach (var file in Directory.EnumerateFiles(folder, "*.json"))
            {
                var row = this.TryRow(file, null, now) ?? (this._last.TryGetValue(file, out var last) && !this._isWhole ? this.TryRow(file, last, now) : null);
                if (row != null)
                {
                    rows.Add(row);
                }
            }
            return rows;
        }

        // Whether the last file read was a whole one, a chat of today or not.
        private Boolean _isWhole;

        private ChatRow TryRow(String file, String known, Int64 now)
        {
            this._isWhole = false;
            try
            {
                var text = known ?? File.ReadAllText(file);
                var row = ReadRow(JsonNode.Parse(text), now);
                this._isWhole = true;
                this._last[file] = text;
                return row;
            }
            catch (Exception e) when (e is IOException || e is JsonException || e is InvalidOperationException || e is FormatException || e is UnauthorizedAccessException)
            {
                return null;
            }
        }

        private static String Text(JsonNode node) => node is JsonValue v && v.TryGetValue<String>(out var s) ? s : "";
        private static Boolean Flag(JsonNode node) => node is JsonValue v && v.TryGetValue<Boolean>(out var b) && b;
        private static Int64 Number(JsonNode node) => node is JsonValue v && v.TryGetValue<Double>(out var d) ? (Int64)d : 0;
        private static IEnumerable<JsonNode> List(JsonNode node) => node is JsonArray a ? a.Where(n => n != null) : Enumerable.Empty<JsonNode>();

        private static ChatRow ReadRow(JsonNode node, Int64 now)
        {
            var id = Text(node?["id"]);
            if (Number(node?["v"]) != 1 || id == "" || !id.All(c => Char.IsAsciiLetterOrDigit(c) || c == '-' || c == '_') || now - Number(node["beat"]) > GoneMs)
            {
                return null;
            }
            var row = new ChatRow { Id = id, Title = Text(node["title"]), State = Text(node["state"]), At = Number(node["at"]), IsOpen = Flag(node["isOpen"]) };
            foreach (var ask in List(node["asks"]))
            {
                row.Asks.Add(new Pending
                {
                    Id = Text(ask["id"]), Kind = Text(ask["kind"]), Chat = id, Title = row.Title, Tool = Text(ask["tool"]), CanAlways = Flag(ask["canAlways"]),
                    Questions = List(ask["questions"]).Select(q => new Question { Text = Text(q["question"]), IsMulti = Flag(q["isMulti"]), Options = List(q["options"]).Select(o => Text(o["label"])).ToList() }).ToList(),
                });
            }
            var reply = node["reply"];
            if (reply != null && row.State == "done" && Text(reply["text"]) != "")
            {
                row.Reply = new Pending
                {
                    Id = Text(reply["id"]) + id, Kind = "reply", Chat = id, Title = row.Title, ReplyId = Text(reply["id"]),
                    Questions = { new Question { Text = Text(reply["text"]), Options = List(reply["options"]).Select(Text).ToList() } },
                };
            }
            return row;
        }

        public void Send(String chat, JsonObject order, Int64 now)
        {
            var inbox = Path.Combine(this._root, "inbox", chat);
            Directory.CreateDirectory(inbox);
            this._count++;
            order["at"] = now;
            var file = Path.Combine(inbox, $"{now}-{Environment.ProcessId}-m{this._count}");
            // Whole or not at all: the chat reads only names that end in .json.
            File.WriteAllText(file + ".tmp", order.ToJsonString());
            File.Move(file + ".tmp", file + ".json");
        }
    }

    // What the mouse's actions say and do now.
    public sealed class Desk
    {
        public const Int32 Answers = 4;
        // The label may have changed as the ring stood open: a press counts only once it could be read.
        private const Int64 ArmMs = 1_200;
        private const Int64 LostMs = 5_000;
        private const Int64 LongTurnMs = 20_000;

        private readonly ChatFolder _folder;
        private readonly Dictionary<String, (String State, Int64 At)> _states = new Dictionary<String, (String, Int64)>();
        private List<ChatRow> _chats = new List<ChatRow>();
        private HashSet<String> _known;
        private List<JsonNode> _picks = new List<JsonNode>();
        private List<String> _chosen = new List<String>();
        private Int64 _since;
        private String _sentId = "";
        private Int64 _sentAt;

        public Desk(ChatFolder folder) => this._folder = folder;

        public Pending Current { get; private set; }

        private Boolean IsSent(Int64 now) => this.Current != null && this.Current.Id == this._sentId && now - this._sentAt < LostMs;
        private Question Step => this.Current != null && this._picks.Count < this.Current.Questions.Count ? this.Current.Questions[this._picks.Count] : null;
        private ChatRow Target => this._chats.OrderByDescending(c => c.State == "working").ThenByDescending(c => c.IsOpen).ThenByDescending(c => c.At).FirstOrDefault();

        // Reads the chats again; names what is worth a haptic signal: needsYou, done, failed.
        public List<String> Look(Int64 now)
        {
            this._chats = this._folder.Read(now);
            var byAge = this._chats.OrderBy(c => c.At).ToList();
            var pending = byAge.SelectMany(c => c.Asks).Concat(byAge.Where(c => c.Reply != null).Select(c => c.Reply)).ToList();
            var signals = new List<String>();
            // Dialogs only the app can answer are worth a signal too.
            var waits = pending.Select(p => p.Id).Concat(byAge.Where(c => c.State == "waiting" && c.Asks.Count == 0).Select(c => $"app-{c.Id}-{c.At}")).ToHashSet();
            if (this._known != null && waits.Any(id => !this._known.Contains(id)))
            {
                signals.Add("needsYou");
            }
            foreach (var c in this._chats)
            {
                var isKnown = this._states.TryGetValue(c.Id, out var was);
                if (isKnown && was.State != c.State && c.State == "failed")
                {
                    signals.Add("failed");
                }
                else if (isKnown && was.State == "working" && c.State == "done" && c.Reply == null && now - was.At > LongTurnMs)
                {
                    signals.Add("done");
                }
                if (!isKnown || was.State != c.State)
                {
                    this._states[c.Id] = (c.State, now);
                }
            }
            this._known = waits;
            var next = pending.FirstOrDefault();
            if (next?.Id != this.Current?.Id)
            {
                this._picks = new List<JsonNode>();
                this._chosen = new List<String>();
                this._since = now;
            }
            this.Current = next;
            return signals;
        }

        public String Label(String action, Int64 now, Words w)
        {
            var c = this.Current;
            if (action == "stop")
            {
                return this.Target?.State == "working" ? $"{w.Stop}\n{this.Target.Title}" : w.Stop;
            }
            if (action.StartsWith("answer", StringComparison.Ordinal))
            {
                var i = action[6] - '1';
                if (this.IsSent(now) || c == null || c.Kind == "permission" || this.Step == null || i >= this.Step.Options.Count)
                {
                    return "–";
                }
                var label = this.Step.Options[i];
                return this._chosen.Contains(label) ? $"✓ {label}" : label;
            }
            if (this.IsSent(now))
            {
                return w.Sent;
            }
            if (action == "allow" && this.Step?.IsMulti == true)
            {
                return w.Done;
            }
            var name = action == "allow" ? w.Allow : action == "deny" ? w.Deny : w.Always;
            return c?.Kind == "permission" && (action != "always" || c.CanAlways) ? $"{name}\n{c.Tool} · {c.Title}" : name;
        }

        // Whether the press did something.
        public Boolean Press(String action, Int64 now)
        {
            if (action == "stop")
            {
                if (this.Target?.State != "working")
                {
                    return false;
                }
                this._folder.Send(this.Target.Id, new JsonObject { ["do"] = "stop" }, now);
                return true;
            }
            var c = this.Current;
            if (c == null || this.IsSent(now) || now - this._since < ArmMs)
            {
                return false;
            }
            if (c.Kind == "permission")
            {
                if (action != "allow" && action != "deny" && !(action == "always" && c.CanAlways))
                {
                    return false;
                }
                this._folder.Send(c.Chat, new JsonObject { ["askId"] = c.Id, ["value"] = action }, now);
                this.Sent(now);
                return true;
            }
            var step = this.Step;
            if (step == null)
            {
                // Sent, and never received: from the start again.
                this._picks = new List<JsonNode>();
                return false;
            }
            if (action == "allow")
            {
                return step.IsMulti && this._chosen.Count > 0 && this.Pick(c, new JsonArray(this._chosen.Select(o => (JsonNode)o).ToArray()), now);
            }
            if (!action.StartsWith("answer", StringComparison.Ordinal) || action[6] - '1' >= step.Options.Count)
            {
                return false;
            }
            var label = step.Options[action[6] - '1'];
            if (c.Kind == "reply")
            {
                this._folder.Send(c.Chat, new JsonObject { ["do"] = "prompt", ["text"] = label, ["replyId"] = c.ReplyId }, now);
                this.Sent(now);
                return true;
            }
            if (step.IsMulti)
            {
                if (!this._chosen.Remove(label))
                {
                    this._chosen.Add(label);
                }
                return true;
            }
            return this.Pick(c, label, now);
        }

        private Boolean Pick(Pending c, JsonNode value, Int64 now)
        {
            this._picks.Add(value);
            this._chosen = new List<String>();
            this._since = now;
            if (this._picks.Count == c.Questions.Count)
            {
                this._folder.Send(c.Chat, new JsonObject { ["askId"] = c.Id, ["value"] = new JsonArray(this._picks.ToArray()).ToJsonString() }, now);
                this._picks = new List<JsonNode>();
                this.Sent(now);
            }
            return true;
        }

        private void Sent(Int64 now)
        {
            this._sentId = this.Current.Id;
            this._sentAt = now;
        }
    }

    public sealed class Words
    {
        public String Allow, Deny, Always, Stop, Sent, Done, Answer;

        public static Words Of(String language) => language == "de"
            ? new Words { Allow = "Erlauben", Deny = "Ablehnen", Always = "Immer erlauben", Stop = "Stopp", Sent = "Gesendet", Done = "Fertig", Answer = "Antwort" }
            : new Words { Allow = "Allow", Deny = "Deny", Always = "Always allow", Stop = "Stop", Sent = "Sent", Done = "Done", Answer = "Answer" };
    }
}
