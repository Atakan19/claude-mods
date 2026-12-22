namespace Loupedeck.ClaudeDeckPlugin
{
    using System;
    using System.Globalization;
    using System.Threading;

    // Claude Code on an MX Master 4: actions for the Actions Ring and the buttons, and a tap in the hand when Claude
    // needs the person, is done or failed.
    public class ClaudeDeckPlugin : Plugin
    {
        private const Int32 LookMs = 300;
        private readonly Object _gate = new Object();
        private Timer _timer;
        private Boolean _isLooking;

        public override Boolean UsesApplicationApiOnly => true;
        public override Boolean HasNoApplication => true;

        internal static Desk Desk { get; } = new Desk(new ChatFolder(ChatFolder.Default));
        internal static Words Words { get; } = Words.Of(new ChatFolder(ChatFolder.Default).Language(CultureInfo.CurrentUICulture.TwoLetterISOLanguageName));
        internal static Int64 Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        internal static event Action Changed;

        public override void Load()
        {
            this.PluginEvents.AddEvent("needsYou", "Claude needs you", "A permission or a question waits for you");
            this.PluginEvents.AddEvent("done", "Claude is done", "A longer turn is over");
            this.PluginEvents.AddEvent("failed", "Claude failed", "A turn ended with an error");
            // The folder tells the chats that a device is there.
            new ChatFolder(ChatFolder.Default).Prepare();
            this._timer = new Timer(_ => this.Look(), null, LookMs, LookMs);
        }

        public override void Unload()
        {
            this._timer?.Dispose();
            this._timer = null;
        }

        private void Look()
        {
            lock (this._gate)
            {
                if (this._isLooking)
                {
                    return;
                }
                this._isLooking = true;
            }
            try
            {
                lock (Desk)
                {
                    foreach (var signal in Desk.Look(Now))
                    {
                        this.PluginEvents.RaiseEvent(signal);
                    }
                }
                Changed?.Invoke();
            }
            catch (Exception e)
            {
                this.Log.Warning(e, "Reading the chats failed");
            }
            finally
            {
                this._isLooking = false;
            }
        }
    }

    public class ClaudeDeckApplication : ClientApplication
    {
        protected override String GetProcessName() => "";
        protected override String GetBundleName() => "";
        public override ClientApplicationStatus GetApplicationStatus() => ClientApplicationStatus.Unknown;
    }

    // One action whose label is what it would do now.
    public abstract class DeckCommand : PluginDynamicCommand
    {
        private readonly String _action;
        private String _shown = "";

        protected DeckCommand(String action, String name, String description)
            : base(displayName: name, description: description, groupName: "Claude") => this._action = action;

        protected override Boolean OnLoad()
        {
            ClaudeDeckPlugin.Changed += this.Refresh;
            return true;
        }

        protected override Boolean OnUnload()
        {
            ClaudeDeckPlugin.Changed -= this.Refresh;
            return true;
        }

        private String Label()
        {
            lock (ClaudeDeckPlugin.Desk)
            {
                return ClaudeDeckPlugin.Desk.Label(this._action, ClaudeDeckPlugin.Now, ClaudeDeckPlugin.Words);
            }
        }

        private void Refresh()
        {
            var label = this.Label();
            if (label != this._shown)
            {
                this._shown = label;
                this.ActionImageChanged();
            }
        }

        protected override void RunCommand(String actionParameter)
        {
            lock (ClaudeDeckPlugin.Desk)
            {
                ClaudeDeckPlugin.Desk.Press(this._action, ClaudeDeckPlugin.Now);
            }
            this.Refresh();
        }

        protected override String GetCommandDisplayName(String actionParameter, PluginImageSize imageSize) => this.Label();
    }

    public class AllowCommand : DeckCommand
    {
        public AllowCommand() : base("allow", ClaudeDeckPlugin.Words.Allow, "Allows what Claude asks for; confirms the choices of a question that takes several") { }
    }

    public class DenyCommand : DeckCommand
    {
        public DenyCommand() : base("deny", ClaudeDeckPlugin.Words.Deny, "Denies what Claude asks for") { }
    }

    public class AlwaysCommand : DeckCommand
    {
        public AlwaysCommand() : base("always", ClaudeDeckPlugin.Words.Always, "Allows it and calls like it from now on, where Claude Code offers that") { }
    }

    public class StopCommand : DeckCommand
    {
        public StopCommand() : base("stop", ClaudeDeckPlugin.Words.Stop, "Stops the turn that runs") { }
    }

    public class Answer1Command : DeckCommand
    {
        public Answer1Command() : base("answer1", ClaudeDeckPlugin.Words.Answer + " 1", "The first answer to Claude's question") { }
    }

    public class Answer2Command : DeckCommand
    {
        public Answer2Command() : base("answer2", ClaudeDeckPlugin.Words.Answer + " 2", "The second answer") { }
    }

    public class Answer3Command : DeckCommand
    {
        public Answer3Command() : base("answer3", ClaudeDeckPlugin.Words.Answer + " 3", "The third answer") { }
    }

    public class Answer4Command : DeckCommand
    {
        public Answer4Command() : base("answer4", ClaudeDeckPlugin.Words.Answer + " 4", "The fourth answer") { }
    }
}
