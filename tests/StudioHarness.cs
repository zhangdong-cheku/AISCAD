using System;
using System.IO;
using System.Reflection;

// Launch the in-process StudioServer dispatcher (zero HTTP ports) for diagnostics.
class StudioHarness
{
    static void Main()
    {
        var asm = Assembly.LoadFrom(Path.GetFullPath("AISCAD.exe"));
        var type = asm.GetType("OpenScadGreen.StudioServer", true);
        using (var server = (IDisposable)Activator.CreateInstance(type,
            new object[] { Path.GetFullPath("studio/dist"), "", null, null, null, null, null }))
        {
            Console.WriteLine(type.GetProperty("Url").GetValue(server, null));
            Console.ReadLine();
        }
    }
}
