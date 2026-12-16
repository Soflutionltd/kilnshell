// .NET Framework 4.8, x64. One request per process; no background input hooks.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using Map = System.Collections.Generic.Dictionary<string, object>;

internal static class Visual {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Key { public ushort Code, Scan; public uint Flags, Time; public UIntPtr Extra; }
    [StructLayout(LayoutKind.Sequential)] struct Mouse { public int X, Y, Delta; public uint Flags, Time; public UIntPtr Extra; }
    [StructLayout(LayoutKind.Explicit)] struct Event {
        [FieldOffset(0)] public uint Type;
        [FieldOffset(8)] public Key Key;
        [FieldOffset(8)] public Mouse Mouse;
    }
    delegate bool Callback(IntPtr window, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(Callback callback, IntPtr param);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder title, int size);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr dc, uint options);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll", EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr window, int index);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint SendInput(uint count, Event[] events, int size);
    [DllImport("user32.dll")] static extern bool GetWindowDisplayAffinity(IntPtr window, out uint flags);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);

    sealed class Refusal : Exception { public Refusal(string reason) : base(reason) {} }
    public sealed class Action {
        public string kind { get; set; }
        public string text { get; set; }
        public string key { get; set; }
        public int x { get; set; }
        public int y { get; set; }
        public int toX { get; set; }
        public int toY { get; set; }
        public int lines { get; set; }
        public bool @double { get; set; }
    }
    public sealed class Frame {
        public string window { get; set; }
        public string app { get; set; }
        public string title { get; set; }
        public string field { get; set; }
        public bool active { get; set; }
        public int left { get; set; }
        public int top { get; set; }
        public int width { get; set; }
        public int height { get; set; }
        public bool Matches(Frame other) {
            return other != null && window == other.window && app == other.app && title == other.title &&
                left == other.left && top == other.top && width == other.width && height == other.height;
        }
    }
    public sealed class Request {
        public string op { get; set; }
        public string window { get; set; }
        public string[] allowed { get; set; }
        public Frame expected { get; set; }
        public Action action { get; set; }
        public bool tree { get; set; }
        public bool image { get; set; }
    }
    static Frame Describe(IntPtr handle, Request request) {
        Rect rect;
        int pid, cloaked;
        if (!IsWindowVisible(handle) || IsIconic(handle) || !GetWindowRect(handle, out rect) ||
            rect.Right <= rect.Left || rect.Bottom <= rect.Top ||
            GetWindowThreadProcessId(handle, out pid) == 0 ||
            (DwmGetWindowAttribute(handle, 14, out cloaked, 4) == 0 && cloaked != 0)) return null;
        string path;
        try {
            using (var process = Process.GetProcessById(pid)) path = process.MainModule.FileName;
        } catch { return null; }
        if (!request.allowed.Contains(path, StringComparer.OrdinalIgnoreCase)) return null;
        var title = new StringBuilder(257);
        GetWindowText(handle, title, title.Capacity);
        return new Frame { window = pid + ":" + handle.ToInt64(), app = path, title = title.ToString(),
            active = handle == GetForegroundWindow(), left = rect.Left, top = rect.Top,
            width = rect.Right - rect.Left, height = rect.Bottom - rect.Top };
    }
    static string CheckFocus(IntPtr handle) {
        if (handle != GetForegroundWindow()) throw new Refusal("changed");
        var focus = AutomationElement.FocusedElement;
        int pid;
        if (focus == null || GetWindowThreadProcessId(handle, out pid) == 0 || focus.Current.ProcessId != pid)
            throw new Refusal("input");
        if (focus.Current.IsPassword) throw new Refusal("protected");
        object pattern;
        if (!focus.Current.IsEnabled || !focus.Current.HasKeyboardFocus ||
            !focus.TryGetCurrentPattern(ValuePattern.Pattern,out pattern) ||
            ((ValuePattern)pattern).Current.IsReadOnly) return null;
        return string.Join(".",focus.GetRuntimeId());
    }
    static void Visit(AutomationElement item, Frame frame, List<Map> nodes, Stopwatch timer, int depth) {
        if (item == null || depth >= 16 || nodes.Count >= 250 || timer.ElapsedMilliseconds >= 2000) return;
        try {
            if (item.Current.IsPassword || item.Current.IsOffscreen) return;
            var bounds = item.Current.BoundingRectangle;
            var name = item.Current.Name ?? "";
            var node = new Map { {"depth",depth}, {"role",item.Current.ControlType.ProgrammaticName},
                {"label", name.Substring(0, Math.Min(name.Length,160))} };
            if (!bounds.IsEmpty) node["bounds"] = new int[] { (int)bounds.Left-frame.left, (int)bounds.Top-frame.top,
                (int)bounds.Width, (int)bounds.Height };
            nodes.Add(node);
            var walker = TreeWalker.ControlViewWalker;
            for (var child=walker.GetFirstChild(item); child!=null && nodes.Count<250 && timer.ElapsedMilliseconds<2000;
                 child=walker.GetNextSibling(child)) Visit(child, frame, nodes, timer, depth+1);
        } catch (ElementNotAvailableException) { return; }
    }
    static string Capture(IntPtr handle, Frame frame) {
        uint affinity;
        const long layered = 0x80000;
        bool reported = GetWindowDisplayAffinity(handle, out affinity);
        if ((reported && affinity != 0) || (!reported && (GetWindowLongPtr(handle,-20).ToInt64() & layered)!=0))
            throw new Refusal("protected");
        if ((long)frame.width * frame.height > 16000000) throw new Refusal("capture");
        using (var bmp = new Bitmap(frame.width, frame.height, PixelFormat.Format24bppRgb))
        using (var stream = new MemoryStream()) {
            using (var graphics = Graphics.FromImage(bmp)) {
                var dc = graphics.GetHdc();
                try { if (!PrintWindow(handle, dc, 2)) throw new Refusal("capture"); }
                finally { graphics.ReleaseHdc(dc); }
            }
            bmp.Save(stream,ImageFormat.Png);
            if (stream.Length >= 11000000) throw new Refusal("capture");
            return Convert.ToBase64String(stream.ToArray());
        }
    }
    static void Send(params Event[] events) {
        if (SendInput((uint)events.Length,events,Marshal.SizeOf(typeof(Event))) != events.Length) throw new Refusal("input");
    }
    static Event Keyboard(ushort code, bool up, bool unicode = false) {
        return new Event { Type = 1, Key = new Key { Code = unicode ? (ushort)0 : code,
            Scan = unicode ? code : (ushort)0, Flags = (up ? 2u:0u) | (unicode ? 4u:0u) } };
    }
    static void Pointer(uint flags, int delta = 0) {
        Send(new Event { Mouse = new Mouse { Flags=flags, Delta=delta } });
    }
    static void Perform(IntPtr handle, Frame frame, Request request) {
        var a = request.action;
        System.Action check = () => {
            if (!frame.Matches(Describe(handle,request))) throw new Refusal("changed");
            string field=CheckFocus(handle);
            if (a.kind=="type" && (field==null || field!=request.expected.field)) throw new Refusal("input");
        };
        check();
        foreach (int key in new[] { 1,2,16,17,18,91,92 }) {
            if (GetAsyncKeyState(key)<0) throw new Refusal("input");
        }
        System.Action<int,int> move = (x,y) => {
            var p = new Point(frame.left+x,frame.top+y);
            if (x<0 || x>=frame.width || y<0 || y>=frame.height || GetAncestor(WindowFromPoint(p),2)!=handle)
                throw new Refusal("changed");
            if (!SetCursorPos(p.X,p.Y)) throw new Refusal("input");
            Point actual;
            if (GetForegroundWindow()!=handle || !GetCursorPos(out actual) || actual!=p ||
                GetAncestor(WindowFromPoint(actual),2)!=handle) throw new Refusal("changed");
        };
        switch (a.kind) {
            case "click":
                for (int index=0;index<(a.@double ? 2 : 1);index++) {
                    check(); move(a.x,a.y);
                    Send(new Event { Mouse=new Mouse { Flags=2 } }, new Event { Mouse=new Mouse { Flags=4 } });
                }
                break;
            case "scroll": move(a.x,a.y); Pointer(0x800,-120*a.lines); break;
            case "drag":
                move(a.x,a.y); Pointer(2);
                try {
                    for (int n=1;n<=12;n++) {
                        check(); move(a.x+(a.toX-a.x)*n/12,a.y+(a.toY-a.y)*n/12);
                        Thread.Sleep(12);
                    }
                } finally { Pointer(4); }
                break;
            case "type":
                foreach (char character in a.text) {
                    check(); Send(Keyboard(character,false,true),Keyboard(character,true,true));
                }
                break;
            case "key":
                var codes = new Dictionary<string,ushort> { {"tab",9},{"enter",13},{"space",32},{"backspace",8},
                    {"escape",27},{"left",37},{"up",38},{"right",39},{"down",40},{"select_all",65},{"undo",90},{"redo",89} };
                ushort code = codes[a.key];
                check();
                if (code>=65) Send(Keyboard(17,false), Keyboard(code,false), Keyboard(code,true), Keyboard(17,true));
                else Send(Keyboard(code,false),Keyboard(code,true));
                break;
            default: throw new Refusal("unsupported");
        }
    }
    static Map Run(Request request) {
        if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) throw new Refusal("unsupported");
        var frames = new List<Frame>();
        IntPtr target=IntPtr.Zero;
        EnumWindows((handle, _) => {
            var item=Describe(handle,request);
            if (item==null) return true;
            frames.Add(item);
            if (item.window==request.window) { target=handle; return false; }
            return frames.Count<128;
        },IntPtr.Zero);
        if (request.op=="visual_windows") return new Map { {"windows", frames} };
        if (target==IntPtr.Zero) throw new Refusal("changed");
        var frame=frames.Last();
        if (request.op=="visual_inspect") {
            if (frame.active) frame.field=CheckFocus(target);
            var output = new Map { {"frame",frame} };
            if (request.tree) {
                var nodes = new List<Map>();
                Visit(AutomationElement.FromHandle(target),frame,nodes,Stopwatch.StartNew(),0);
                output["nodes"]=nodes;
            }
            if (request.image) output["image"]=Capture(target,frame);
            if (!frame.Matches(Describe(target,request)) || frame.active!=(target==GetForegroundWindow())) throw new Refusal("changed");
            return output;
        }
        if (request.op=="visual_focus") {
            if (!SetForegroundWindow(target) || GetForegroundWindow()!=target) throw new Refusal("focus");
        } else if (request.op=="visual_action" && frame.Matches(request.expected)) Perform(target,frame,request);
        else throw new Refusal("changed");
        return new Map { {"ok",true} };
    }
    [MTAThread] static void Main() {
        var json = new JavaScriptSerializer { MaxJsonLength=16*1024*1024 };
        Console.InputEncoding=new UTF8Encoding(false);
        Console.OutputEncoding=new UTF8Encoding(false);
        Map response;
        try { response=Run(json.Deserialize<Request>(Console.In.ReadToEnd())); }
        catch (Refusal reason) { response = new Map { {"error",reason.Message} }; }
        catch { response = new Map { {"error","unsupported"} }; }
        Console.Write(json.Serialize(response));
    }
}
