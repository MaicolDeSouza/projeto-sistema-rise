# Manda um arquivo de bytes CRUS (TSPL ou ZPL) a uma impressora do Windows, sem driver no meio: e assim que a termica
# entende o desenho pronto do Rise. Usado por scripts/impressao-pc.js, um trabalho por vez.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File imprimir-cru.ps1 -Arquivo <caminho> [-Impressora <nome>]
#
# Sem -Impressora, usa a impressora padrao do Windows. Sai com 0 quando a impressora aceitou todos os bytes; com erro,
# escreve o motivo no stderr e sai com 1 (o programa devolve FALHOU com esse texto).
param(
  [Parameter(Mandatory = $true)][string]$Arquivo,
  [string]$Impressora = ""
)
$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class ImpressaoCrua {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOC_INFO_1 {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }

  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool OpenPrinter(string nome, out IntPtr h, IntPtr padrao);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern int StartDocPrinter(IntPtr h, int nivel, [In] DOC_INFO_1 doc);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool WritePrinter(IntPtr h, byte[] bytes, int quantos, out int escritos);

  public static void Enviar(string impressora, byte[] bytes) {
    IntPtr h;
    if (!OpenPrinter(impressora, out h, IntPtr.Zero)) throw new Exception("Impressora nao encontrada: " + impressora + " (erro " + Marshal.GetLastWin32Error() + ")");
    try {
      // RAW: o spooler entrega os bytes como vieram, sem passar pelo driver.
      var doc = new DOC_INFO_1 { pDocName = "Rise - etiquetas", pDataType = "RAW" };
      if (StartDocPrinter(h, 1, doc) == 0) throw new Exception("StartDocPrinter falhou (erro " + Marshal.GetLastWin32Error() + ")");
      try {
        if (!StartPagePrinter(h)) throw new Exception("StartPagePrinter falhou (erro " + Marshal.GetLastWin32Error() + ")");
        int escritos;
        bool ok = WritePrinter(h, bytes, bytes.Length, out escritos);
        EndPagePrinter(h);
        if (!ok || escritos != bytes.Length) throw new Exception("A impressora aceitou " + escritos + " de " + bytes.Length + " bytes (erro " + Marshal.GetLastWin32Error() + ")");
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
"@

try {
  if (-not $Impressora) {
    $Impressora = (Get-CimInstance Win32_Printer | Where-Object { $_.Default }).Name
    if (-not $Impressora) { throw "Nenhuma impressora escolhida e o Windows nao tem impressora padrao." }
  }
  $bytes = [System.IO.File]::ReadAllBytes($Arquivo)
  [ImpressaoCrua]::Enviar($Impressora, $bytes)
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
