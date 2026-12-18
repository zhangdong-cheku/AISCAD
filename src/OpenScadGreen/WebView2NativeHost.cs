using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace OpenScadGreen
{
    [StructLayout(LayoutKind.Sequential)]
    internal struct WebView2Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;

        public WebView2Rect(int left, int top, int right, int bottom)
        {
            Left = left;
            Top = top;
            Right = right;
            Bottom = bottom;
        }
    }

    [ComImport, Guid("b96d755e-0319-4e92-a296-23436f46a1fc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2Environment
    {
        [PreserveSig] int CreateCoreWebView2Controller(IntPtr parentWindow, ICoreWebView2CreateCoreWebView2ControllerCompletedHandler handler);
        [PreserveSig] int CreateWebResourceResponse(IntPtr content, int statusCode, [MarshalAs(UnmanagedType.LPWStr)] string reasonPhrase, [MarshalAs(UnmanagedType.LPWStr)] string headers, out IntPtr response);
        [PreserveSig] int get_BrowserVersionString([MarshalAs(UnmanagedType.LPWStr)] out string versionInfo);
        [PreserveSig] int add_NewBrowserVersionAvailable(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_NewBrowserVersionAvailable(long token);
    }

    [ComImport, Guid("4d00c0d1-9434-4eb6-8078-8697a560334f"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2Controller
    {
        [PreserveSig] int get_IsVisible([MarshalAs(UnmanagedType.Bool)] out bool isVisible);
        [PreserveSig] int put_IsVisible([MarshalAs(UnmanagedType.Bool)] bool isVisible);
        [PreserveSig] int get_Bounds(out WebView2Rect bounds);
        [PreserveSig] int put_Bounds(WebView2Rect bounds);
        [PreserveSig] int get_ZoomFactor(out double zoomFactor);
        [PreserveSig] int put_ZoomFactor(double zoomFactor);
        [PreserveSig] int add_ZoomFactorChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_ZoomFactorChanged(long token);
        [PreserveSig] int SetBoundsAndZoomFactor(WebView2Rect bounds, double zoomFactor);
        [PreserveSig] int MoveFocus(int reason);
        [PreserveSig] int add_MoveFocusRequested(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_MoveFocusRequested(long token);
        [PreserveSig] int add_GotFocus(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_GotFocus(long token);
        [PreserveSig] int add_LostFocus(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_LostFocus(long token);
        [PreserveSig] int add_AcceleratorKeyPressed(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_AcceleratorKeyPressed(long token);
        [PreserveSig] int get_ParentWindow(out IntPtr parentWindow);
        [PreserveSig] int put_ParentWindow(IntPtr parentWindow);
        [PreserveSig] int NotifyParentWindowPositionChanged();
        [PreserveSig] int Close();
        [PreserveSig] int get_CoreWebView2(out ICoreWebView2 coreWebView2);
    }

    // Complete 58-method vtable of ICoreWebView2
    [ComImport, Guid("76eceacb-0462-4d94-ac83-423a6793775e"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2
    {
        [PreserveSig] int get_Settings(out ICoreWebView2Settings settings);
        [PreserveSig] int get_Source([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int Navigate([MarshalAs(UnmanagedType.LPWStr)] string uri);
        [PreserveSig] int NavigateToString([MarshalAs(UnmanagedType.LPWStr)] string htmlContent);
        [PreserveSig] int add_NavigationStarting(ICoreWebView2NavigationStartingEventHandler eventHandler, out long token);
        [PreserveSig] int remove_NavigationStarting(long token);
        [PreserveSig] int add_ContentLoading(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_ContentLoading(long token);
        [PreserveSig] int add_SourceChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_SourceChanged(long token);
        [PreserveSig] int add_HistoryChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_HistoryChanged(long token);
        [PreserveSig] int add_NavigationCompleted(ICoreWebView2NavigationCompletedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_NavigationCompleted(long token);
        [PreserveSig] int add_FrameNavigationStarting(ICoreWebView2NavigationStartingEventHandler eventHandler, out long token);
        [PreserveSig] int remove_FrameNavigationStarting(long token);
        [PreserveSig] int add_FrameNavigationCompleted(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_FrameNavigationCompleted(long token);
        [PreserveSig] int add_ScriptDialogOpening(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_ScriptDialogOpening(long token);
        [PreserveSig] int add_PermissionRequested(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_PermissionRequested(long token);
        [PreserveSig] int add_ProcessFailed(ICoreWebView2ProcessFailedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_ProcessFailed(long token);
        [PreserveSig] int AddScriptToExecuteOnDocumentCreated([MarshalAs(UnmanagedType.LPWStr)] string javaScript, IntPtr handler);
        [PreserveSig] int RemoveScriptToExecuteOnDocumentCreated([MarshalAs(UnmanagedType.LPWStr)] string id);
        [PreserveSig] int ExecuteScript([MarshalAs(UnmanagedType.LPWStr)] string javaScript, ICoreWebView2ExecuteScriptCompletedHandler handler);
        [PreserveSig] int CapturePreview(int imageFormat, IntPtr imageStream, IntPtr handler);
        [PreserveSig] int Reload();
        [PreserveSig] int PostWebMessageAsJson([MarshalAs(UnmanagedType.LPWStr)] string webMessageAsJson);
        [PreserveSig] int PostWebMessageAsString([MarshalAs(UnmanagedType.LPWStr)] string webMessageAsString);
        [PreserveSig] int add_WebMessageReceived(ICoreWebView2WebMessageReceivedEventHandler handler, out long token);
        [PreserveSig] int remove_WebMessageReceived(long token);
        [PreserveSig] int CallDevToolsProtocolMethod([MarshalAs(UnmanagedType.LPWStr)] string methodName, [MarshalAs(UnmanagedType.LPWStr)] string parametersAsJson, IntPtr handler);
        [PreserveSig] int get_BrowserProcessId(out uint value);
        [PreserveSig] int get_CanGoBack(out int canGoBack);
        [PreserveSig] int get_CanGoForward(out int canGoForward);
        [PreserveSig] int GoBack();
        [PreserveSig] int GoForward();
        [PreserveSig] int GetDevToolsProtocolEventReceiver([MarshalAs(UnmanagedType.LPWStr)] string eventName, out IntPtr receiver);
        [PreserveSig] int Stop();
        [PreserveSig] int add_NewWindowRequested(ICoreWebView2NewWindowRequestedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_NewWindowRequested(long token);
        [PreserveSig] int add_DocumentTitleChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_DocumentTitleChanged(long token);
        [PreserveSig] int get_DocumentTitle([MarshalAs(UnmanagedType.LPWStr)] out string title);
        [PreserveSig] int AddHostObjectToScript([MarshalAs(UnmanagedType.LPWStr)] string name, [In] ref object rawObject);
        [PreserveSig] int RemoveHostObjectFromScript([MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int OpenDevToolsWindow();
        [PreserveSig] int add_ContainsFullScreenElementChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_ContainsFullScreenElementChanged(long token);
        [PreserveSig] int get_ContainsFullScreenElement(out int containsFullScreenElement);
        [PreserveSig] int add_WebResourceRequested(ICoreWebView2WebResourceRequestedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_WebResourceRequested(long token);
        [PreserveSig] int AddWebResourceRequestedFilter([MarshalAs(UnmanagedType.LPWStr)] string uri, int resourceContext);
        [PreserveSig] int RemoveWebResourceRequestedFilter([MarshalAs(UnmanagedType.LPWStr)] string uri, int resourceContext);
        [PreserveSig] int add_WindowCloseRequested(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_WindowCloseRequested(long token);
    }

    // Flattened 70-method COM vtable of ICoreWebView2_3 (ICoreWebView2 [58] + ICoreWebView2_2 [7] + ICoreWebView2_3 [5])
    [ComImport, Guid("a0d6df20-3b92-416d-aa0c-437a9c727857"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2_3
    {
        [PreserveSig] int get_Settings(out ICoreWebView2Settings settings);
        [PreserveSig] int get_Source([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int Navigate([MarshalAs(UnmanagedType.LPWStr)] string uri);
        [PreserveSig] int NavigateToString([MarshalAs(UnmanagedType.LPWStr)] string htmlContent);
        [PreserveSig] int add_NavigationStarting(ICoreWebView2NavigationStartingEventHandler eventHandler, out long token);
        [PreserveSig] int remove_NavigationStarting(long token);
        [PreserveSig] int add_ContentLoading(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_ContentLoading(long token);
        [PreserveSig] int add_SourceChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_SourceChanged(long token);
        [PreserveSig] int add_HistoryChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_HistoryChanged(long token);
        [PreserveSig] int add_NavigationCompleted(ICoreWebView2NavigationCompletedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_NavigationCompleted(long token);
        [PreserveSig] int add_FrameNavigationStarting(ICoreWebView2NavigationStartingEventHandler eventHandler, out long token);
        [PreserveSig] int remove_FrameNavigationStarting(long token);
        [PreserveSig] int add_FrameNavigationCompleted(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_FrameNavigationCompleted(long token);
        [PreserveSig] int add_ScriptDialogOpening(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_ScriptDialogOpening(long token);
        [PreserveSig] int add_PermissionRequested(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_PermissionRequested(long token);
        [PreserveSig] int add_ProcessFailed(ICoreWebView2ProcessFailedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_ProcessFailed(long token);
        [PreserveSig] int AddScriptToExecuteOnDocumentCreated([MarshalAs(UnmanagedType.LPWStr)] string javaScript, IntPtr handler);
        [PreserveSig] int RemoveScriptToExecuteOnDocumentCreated([MarshalAs(UnmanagedType.LPWStr)] string id);
        [PreserveSig] int ExecuteScript([MarshalAs(UnmanagedType.LPWStr)] string javaScript, ICoreWebView2ExecuteScriptCompletedHandler handler);
        [PreserveSig] int CapturePreview(int imageFormat, IntPtr imageStream, IntPtr handler);
        [PreserveSig] int Reload();
        [PreserveSig] int PostWebMessageAsJson([MarshalAs(UnmanagedType.LPWStr)] string webMessageAsJson);
        [PreserveSig] int PostWebMessageAsString([MarshalAs(UnmanagedType.LPWStr)] string webMessageAsString);
        [PreserveSig] int add_WebMessageReceived(ICoreWebView2WebMessageReceivedEventHandler handler, out long token);
        [PreserveSig] int remove_WebMessageReceived(long token);
        [PreserveSig] int CallDevToolsProtocolMethod([MarshalAs(UnmanagedType.LPWStr)] string methodName, [MarshalAs(UnmanagedType.LPWStr)] string parametersAsJson, IntPtr handler);
        [PreserveSig] int get_BrowserProcessId(out uint value);
        [PreserveSig] int get_CanGoBack(out int canGoBack);
        [PreserveSig] int get_CanGoForward(out int canGoForward);
        [PreserveSig] int GoBack();
        [PreserveSig] int GoForward();
        [PreserveSig] int GetDevToolsProtocolEventReceiver([MarshalAs(UnmanagedType.LPWStr)] string eventName, out IntPtr receiver);
        [PreserveSig] int Stop();
        [PreserveSig] int add_NewWindowRequested(ICoreWebView2NewWindowRequestedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_NewWindowRequested(long token);
        [PreserveSig] int add_DocumentTitleChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_DocumentTitleChanged(long token);
        [PreserveSig] int get_DocumentTitle([MarshalAs(UnmanagedType.LPWStr)] out string title);
        [PreserveSig] int AddHostObjectToScript([MarshalAs(UnmanagedType.LPWStr)] string name, [In] ref object rawObject);
        [PreserveSig] int RemoveHostObjectFromScript([MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int OpenDevToolsWindow();
        [PreserveSig] int add_ContainsFullScreenElementChanged(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_ContainsFullScreenElementChanged(long token);
        [PreserveSig] int get_ContainsFullScreenElement(out int containsFullScreenElement);
        [PreserveSig] int add_WebResourceRequested(ICoreWebView2WebResourceRequestedEventHandler eventHandler, out long token);
        [PreserveSig] int remove_WebResourceRequested(long token);
        [PreserveSig] int AddWebResourceRequestedFilter([MarshalAs(UnmanagedType.LPWStr)] string uri, int resourceContext);
        [PreserveSig] int RemoveWebResourceRequestedFilter([MarshalAs(UnmanagedType.LPWStr)] string uri, int resourceContext);
        [PreserveSig] int add_WindowCloseRequested(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_WindowCloseRequested(long token);
        // ICoreWebView2_2
        [PreserveSig] int add_WebResourceResponseReceived(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_WebResourceResponseReceived(long token);
        [PreserveSig] int NavigateWithWebResourceRequest(IntPtr request);
        [PreserveSig] int add_DOMContentLoaded(IntPtr eventHandler, out long token);
        [PreserveSig] int remove_DOMContentLoaded(long token);
        [PreserveSig] int get_CookieManager(out IntPtr cookieManager);
        [PreserveSig] int get_Environment(out ICoreWebView2Environment environment);
        // ICoreWebView2_3
        [PreserveSig] int TrySuspend(IntPtr handler);
        [PreserveSig] int Resume();
        [PreserveSig] int get_IsSuspended(out int isSuspended);
        [PreserveSig] int SetVirtualHostNameToFolderMapping([MarshalAs(UnmanagedType.LPWStr)] string hostName, [MarshalAs(UnmanagedType.LPWStr)] string folderPath, int accessKind);
        [PreserveSig] int ClearVirtualHostNameToFolderMapping([MarshalAs(UnmanagedType.LPWStr)] string hostName);
    }

    [ComImport, Guid("79e0aea4-990b-42d9-aa1d-0fcc2e5bc7f1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2ProcessFailedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2ProcessFailedEventArgs args);
    }

    [ComImport, Guid("8155a9a4-1474-4a86-8cae-151b0fa6b8ca"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2ProcessFailedEventArgs
    {
        [PreserveSig] int get_ProcessFailedKind(out int kind);
    }

    [ComImport, Guid("e562e4f0-d7fa-43ac-8d71-c05150499f00"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2Settings
    {
        [PreserveSig] int get_IsScriptEnabled([MarshalAs(UnmanagedType.Bool)] out bool enabled);
        [PreserveSig] int put_IsScriptEnabled([MarshalAs(UnmanagedType.Bool)] bool enabled);
        [PreserveSig] int get_IsWebMessageEnabled([MarshalAs(UnmanagedType.Bool)] out bool enabled);
        [PreserveSig] int put_IsWebMessageEnabled([MarshalAs(UnmanagedType.Bool)] bool enabled);
        [PreserveSig] int get_AreDefaultScriptDialogsEnabled([MarshalAs(UnmanagedType.Bool)] out bool enabled);
        [PreserveSig] int put_AreDefaultScriptDialogsEnabled([MarshalAs(UnmanagedType.Bool)] bool enabled);
        [PreserveSig] int get_IsStatusBarEnabled([MarshalAs(UnmanagedType.Bool)] out bool enabled);
        [PreserveSig] int put_IsStatusBarEnabled([MarshalAs(UnmanagedType.Bool)] bool enabled);
        [PreserveSig] int get_AreDevToolsEnabled([MarshalAs(UnmanagedType.Bool)] out bool enabled);
        [PreserveSig] int put_AreDevToolsEnabled([MarshalAs(UnmanagedType.Bool)] bool enabled);
        [PreserveSig] int get_AreDefaultContextMenusEnabled([MarshalAs(UnmanagedType.Bool)] out bool enabled);
        [PreserveSig] int put_AreDefaultContextMenusEnabled([MarshalAs(UnmanagedType.Bool)] bool enabled);
    }

    [ComImport, Guid("4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler
    {
        [PreserveSig] int Invoke(int errorCode, ICoreWebView2Environment result);
    }

    [ComImport, Guid("6c4819f3-c9b7-4260-8127-c9f5bde7f68c"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2CreateCoreWebView2ControllerCompletedHandler
    {
        [PreserveSig] int Invoke(int errorCode, ICoreWebView2Controller result);
    }

    [ComImport, Guid("d33a35bf-1c49-4f98-93ab-006e0533fe1c"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NavigationCompletedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2NavigationCompletedEventArgs args);
    }

    [ComImport, Guid("30d68b7d-20d9-4752-a9ca-ec8448fbb5c1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NavigationCompletedEventArgs
    {
        [PreserveSig] int get_IsSuccess(out int isSuccess);
        [PreserveSig] int get_WebErrorStatus(out int webErrorStatus);
        [PreserveSig] int get_NavigationId(out ulong navigationId);
    }

    [ComImport, Guid("9adbe429-f36d-432b-9ddc-f8881fbd76e3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NavigationStartingEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2NavigationStartingEventArgs args);
    }

    [ComImport, Guid("5b495469-e119-438a-9b18-7604f25f2e49"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NavigationStartingEventArgs
    {
        [PreserveSig] int get_Uri([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int get_IsUserInitiated(out int isUserInitiated);
        [PreserveSig] int get_IsRedirected(out int isRedirected);
        [PreserveSig] int get_RequestHeaders(out ICoreWebView2HttpRequestHeaders requestHeaders);
        [PreserveSig] int get_Cancel(out int cancel);
        [PreserveSig] int put_Cancel(int cancel);
        [PreserveSig] int get_NavigationId(out ulong navigationId);
    }

    [ComImport, Guid("d4c185fe-c81c-4989-97af-2d3fa7ab5651"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NewWindowRequestedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2NewWindowRequestedEventArgs args);
    }

    [ComImport, Guid("34acb11c-fc37-4418-9132-f9c21d1eafb9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2NewWindowRequestedEventArgs
    {
        [PreserveSig] int get_Uri([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int put_NewWindow(IntPtr newWindow);
        [PreserveSig] int get_NewWindow(out IntPtr newWindow);
        [PreserveSig] int put_Handled(int handled);
        [PreserveSig] int get_Handled(out int handled);
        [PreserveSig] int get_IsUserInitiated(out int isUserInitiated);
        [PreserveSig] int GetDeferral(out ICoreWebView2Deferral deferral);
        [PreserveSig] int get_WindowFeatures(out IntPtr windowFeatures);
    }

    [ComImport, Guid("49511172-cc67-4bca-9923-137112f4c4cc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2ExecuteScriptCompletedHandler
    {
        [PreserveSig] int Invoke(int errorCode, [MarshalAs(UnmanagedType.LPWStr)] string resultObjectAsJson);
    }

    [ComImport, Guid("ab00b74c-15f1-4646-80e8-e76341d25d71"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2WebResourceRequestedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2WebResourceRequestedEventArgs args);
    }

    [ComImport, Guid("453e667f-12c7-49d4-be6d-ddbe7956f57a"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2WebResourceRequestedEventArgs
    {
        [PreserveSig] int get_Request(out ICoreWebView2WebResourceRequest request);
        [PreserveSig] int get_Response(out IntPtr response);
        [PreserveSig] int put_Response(IntPtr response);
        [PreserveSig] int GetDeferral(out ICoreWebView2Deferral deferral);
        [PreserveSig] int get_ResourceContext(out int context);
    }

    [ComImport, Guid("97055cd4-512c-4264-8b5f-e3f446cea6a5"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2WebResourceRequest
    {
        [PreserveSig] int get_Uri([MarshalAs(UnmanagedType.LPWStr)] out string uri);
        [PreserveSig] int put_Uri([MarshalAs(UnmanagedType.LPWStr)] string uri);
        [PreserveSig] int get_Method([MarshalAs(UnmanagedType.LPWStr)] out string method);
        [PreserveSig] int put_Method([MarshalAs(UnmanagedType.LPWStr)] string method);
        [PreserveSig] int get_Content(out IStream content);
        [PreserveSig] int put_Content(IntPtr content);
        [PreserveSig] int get_Headers(out ICoreWebView2HttpRequestHeaders headers);
    }

    [ComImport, Guid("e86cac0e-5523-465c-b536-8fb9fc8c8c60"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2HttpRequestHeaders
    {
        [PreserveSig] int GetHeader([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.LPWStr)] out string value);
        [PreserveSig] int GetHeaders([MarshalAs(UnmanagedType.LPWStr)] string name, out IntPtr iterator);
        [PreserveSig] int Contains([MarshalAs(UnmanagedType.LPWStr)] string name, out int contains);
        [PreserveSig] int SetHeader([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.LPWStr)] string value);
        [PreserveSig] int RemoveHeader([MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int GetIterator(out IntPtr iterator);
    }

    [ComImport, Guid("c10e7f7b-b585-46f0-a623-8befbf3e4ee0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2Deferral
    {
        [PreserveSig] int Complete();
    }

    [ComImport, Guid("57213f19-00e6-49fa-8e07-898ea01ecbd2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2WebMessageReceivedEventHandler
    {
        [PreserveSig] int Invoke(ICoreWebView2 sender, ICoreWebView2WebMessageReceivedEventArgs args);
    }

    [ComImport, Guid("0f99a40c-e962-4207-9e92-e3d542eff849"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface ICoreWebView2WebMessageReceivedEventArgs
    {
        [PreserveSig] int get_Source([MarshalAs(UnmanagedType.LPWStr)] out string source);
        [PreserveSig] int get_WebMessageAsJson([MarshalAs(UnmanagedType.LPWStr)] out string webMessageAsJson);
        [PreserveSig] int TryGetWebMessageAsString([MarshalAs(UnmanagedType.LPWStr)] out string webMessageAsString);
    }

    /// <summary>
    /// Pure .NET Framework 4.0 native COM host for Microsoft Edge WebView2 (Win7 SP1 / Win10 / Win11).
    /// Zero managed NuGet DLL dependencies, zero local HTTP server, zero TCP ports:
    ///   - Static app assets & Web Workers served directly by Chromium C++ via SetVirtualHostNameToFolderMapping (https://aiscad.local)
    ///   - Request/response & zero-copy 50+ MB binary STL blobs intercepted in-process via WebResourceRequested (https://api.aiscad.local)
    ///   - Streaming AI SSE & low-overhead heartbeat/crash beacons bridged via WebMessageReceived / PostWebMessageAsJson
    /// </summary>
    internal sealed class WebView2NativeHost : IDisposable
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr LoadLibrary(string lpFileName);

        [DllImport("kernel32.dll", CharSet = CharSet.Ansi, SetLastError = true)]
        private static extern IntPtr GetProcAddress(IntPtr hModule, string procName);

        [DllImport("shlwapi.dll")]
        private static extern IntPtr SHCreateMemStream(byte[] pInit, uint cbInit);

        [DllImport("shlwapi.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
        private static extern int SHCreateStreamOnFileEx(
            string pszFile,
            uint grfMode,
            uint dwAttributes,
            [MarshalAs(UnmanagedType.Bool)] bool fCreate,
            IntPtr pstmTemplate,
            out IntPtr ppstm);

        private const uint STGM_READ_SHARE_DENY_NONE = 0x00000040u;
        private const int COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW = 1;
        private const int COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL = 0;

        [UnmanagedFunctionPointer(CallingConvention.StdCall, CharSet = CharSet.Unicode)]
        private delegate int CreateEnvDelegate(
            string browserExecutableFolder,
            string userDataFolder,
            IntPtr environmentOptions,
            ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler handler);

        private readonly Control _hostControl;
        private readonly StudioServer _server;
        private readonly Action _onReady;
        private readonly Action<string> _onError;
        private ICoreWebView2Environment _environment;
        private ICoreWebView2Controller _controller;
        private ICoreWebView2 _webview;
        private string _pendingUrl;
        private string _userDataFolder;
        private ProcFailHandler _procHandler;
        private WebResourceHandler _resHandler;
        private WebMessageHandler _msgHandler;
        private int _recoverCount;
        private DateTime _recoverWindow = DateTime.MinValue;
        private EnvHandler _envHandler;
        private CtrlHandler _ctrlHandler;
        private NavHandler _navHandler;
        private NavStartHandler _navStartHandler;
        private NewWinHandler _newWinHandler;
        private volatile bool _disposed;
        private volatile bool _reinitPending;
        private bool _virtualHostMapped;
        private readonly object _streamLock = new object();
        private readonly Dictionary<string, CancellationTokenSource> _activeStreams =
            new Dictionary<string, CancellationTokenSource>(StringComparer.Ordinal);

        public WebView2NativeHost(Control hostControl, StudioServer server, Action onReady, Action<string> onError)
        {
            _hostControl = hostControl;
            _server = server;
            _onReady = onReady;
            _onError = onError;
        }

        public bool Initialize(string url, string userDataFolder)
        {
            _disposed = false;
            _pendingUrl = string.IsNullOrEmpty(url) ? StudioServer.AppUrl : url;
            _userDataFolder = userDataFolder;
            try
            {
                string loaderPath = PortablePaths.WebView2LoaderPath;
                if (!File.Exists(loaderPath))
                {
                    _onError("未找到 WebView2Loader.dll (" + loaderPath + ")");
                    return false;
                }

                string extraArgs = "--disable-background-networking --disable-extensions --disable-sync --disable-component-update --disable-gpu-shader-disk-cache --disk-cache-size=33554432";
                if (AppInfo.SafeModeActive || string.Equals(Environment.GetEnvironmentVariable("AISCAD_DISABLE_GPU"), "1", StringComparison.Ordinal))
                {
                    extraArgs += " --disable-gpu --disable-gpu-compositing";
                }
                else
                {
                    extraArgs += " --enable-gpu-rasterization --enable-zero-copy";
                }
                Environment.SetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", extraArgs);

                IntPtr hMod = LoadLibrary(loaderPath);
                if (hMod == IntPtr.Zero)
                {
                    _onError("无法加载 WebView2Loader.dll (Win32=" + Marshal.GetLastWin32Error() + ")");
                    return false;
                }

                IntPtr proc = GetProcAddress(hMod, "CreateCoreWebView2EnvironmentWithOptions");
                if (proc == IntPtr.Zero)
                {
                    _onError("WebView2Loader.dll 缺少导出函数 CreateCoreWebView2EnvironmentWithOptions");
                    return false;
                }

                Directory.CreateDirectory(userDataFolder);
                CreateEnvDelegate createEnv = (CreateEnvDelegate)Marshal.GetDelegateForFunctionPointer(proc, typeof(CreateEnvDelegate));
                _envHandler = new EnvHandler(this);
                string fixedBrowserFolder = PortablePaths.WebView2FixedRuntimeDir;
                int hr = createEnv(fixedBrowserFolder, userDataFolder, IntPtr.Zero, _envHandler);
                if (hr < 0)
                {
                    _onError("WebView2 初始化失败 (HRESULT=0x" + hr.ToString("X8") + ")");
                    return false;
                }
                return true;
            }
            catch (Exception ex)
            {
                _onError(ex.Message);
                return false;
            }
        }

        public void UpdateBounds()
        {
            if (_controller == null || _hostControl.IsDisposed) return;
            Rectangle r = _hostControl.ClientRectangle;
            try
            {
                _controller.put_Bounds(new WebView2Rect(r.Left, r.Top, r.Right, r.Bottom));
            }
            catch { }
        }

        public void NotifyParentMoved()
        {
            if (_controller == null) return;
            try { _controller.NotifyParentWindowPositionChanged(); } catch { }
        }

        public void ExecuteScript(string javaScript, Action<string> onCompleted)
        {
            if (_webview == null || _disposed)
            {
                if (onCompleted != null) onCompleted(null);
                return;
            }
            try
            {
                _webview.ExecuteScript(javaScript ?? "", new ExecScriptHandler(onCompleted));
            }
            catch
            {
                if (onCompleted != null) onCompleted(null);
            }
        }

        private void OnEnvironmentCreated(int hr, ICoreWebView2Environment env)
        {
            if (hr < 0 || env == null)
            {
                _onError("系统未安装 WebView2 运行时 (HRESULT=0x" + hr.ToString("X8") + ")");
                return;
            }
            _environment = env;
            _ctrlHandler = new CtrlHandler(this);
            int chr = _environment.CreateCoreWebView2Controller(_hostControl.Handle, _ctrlHandler);
            if (chr < 0)
            {
                _onError("创建 WebView2 控制器失败 (HRESULT=0x" + chr.ToString("X8") + ")");
            }
        }

        private void OnControllerCreated(int hr, ICoreWebView2Controller controller)
        {
            if (hr < 0 || controller == null)
            {
                _onError("WebView2 控制器初始化失败 (HRESULT=0x" + hr.ToString("X8") + ")");
                return;
            }
            _controller = controller;
            _controller.get_CoreWebView2(out _webview);
            if (_webview == null)
            {
                _onError("无法获取 CoreWebView2 实例");
                return;
            }

            try
            {
                ICoreWebView2Settings settings;
                if (_webview.get_Settings(out settings) == 0 && settings != null)
                {
                    bool allowDevTools = AppInfo.DevToolsEnabled ||
                        string.Equals(Environment.GetEnvironmentVariable("AISCAD_DEVTOOLS"), "1", StringComparison.Ordinal) ||
                        FeatureFlags.IsEnabled("devtools", false);
                    settings.put_IsWebMessageEnabled(true);
                    settings.put_IsStatusBarEnabled(false);
                    settings.put_AreDevToolsEnabled(allowDevTools);
                    settings.put_AreDefaultContextMenusEnabled(true);
                }
            }
            catch { }

            _virtualHostMapped = false;
            if (_server != null && Directory.Exists(_server.StudioDistRoot))
            {
                try
                {
                    ICoreWebView2_3 wv3 = _webview as ICoreWebView2_3;
                    if (wv3 != null)
                    {
                        int mhr = wv3.SetVirtualHostNameToFolderMapping(
                            StudioServer.VirtualAppHost,
                            _server.StudioDistRoot,
                            COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW);
                        _virtualHostMapped = (mhr >= 0);
                    }
                }
                catch { }
            }

            long token;
            _resHandler = new WebResourceHandler(this);
            _webview.AddWebResourceRequestedFilter(StudioServer.VirtualApiOrigin + "/*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
            if (!_virtualHostMapped)
            {
                _webview.AddWebResourceRequestedFilter(StudioServer.VirtualAppOrigin + "/*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
            }
            _webview.add_WebResourceRequested(_resHandler, out token);

            _msgHandler = new WebMessageHandler(this);
            _webview.add_WebMessageReceived(_msgHandler, out token);

            _webview.AddScriptToExecuteOnDocumentCreated(
                "window.__AISCAD_INPROC__=true;window.__AISCAD_API_ORIGIN__='" + StudioServer.VirtualApiOrigin + "';",
                IntPtr.Zero);

            _navStartHandler = new NavStartHandler(this);
            _webview.add_NavigationStarting(_navStartHandler, out token);
            _webview.add_FrameNavigationStarting(_navStartHandler, out token);
            _newWinHandler = new NewWinHandler(this);
            _webview.add_NewWindowRequested(_newWinHandler, out token);

            _navHandler = new NavHandler(this);
            _webview.add_NavigationCompleted(_navHandler, out token);
            _procHandler = new ProcFailHandler(this);
            _webview.add_ProcessFailed(_procHandler, out token);

            UpdateBounds();
            _controller.put_IsVisible(true);
            _webview.Navigate(_pendingUrl);
        }

        private static bool IsAllowedInternalNavigationUri(string rawUri)
        {
            if (string.IsNullOrEmpty(rawUri)) return false;
            if (string.Equals(rawUri, "about:blank", StringComparison.OrdinalIgnoreCase)) return true;
            Uri parsed;
            if (!Uri.TryCreate(rawUri, UriKind.Absolute, out parsed)) return false;
            return string.Equals(parsed.Scheme, "https", StringComparison.OrdinalIgnoreCase) &&
                   string.Equals(parsed.Host, StudioServer.VirtualAppHost, StringComparison.OrdinalIgnoreCase);
        }

        private void OnNavigationStarting(ICoreWebView2NavigationStartingEventArgs args)
        {
            if (args == null) return;
            try
            {
                string uri;
                if (args.get_Uri(out uri) != 0 || string.IsNullOrEmpty(uri)) return;
                if (IsAllowedInternalNavigationUri(uri)) return;

                args.put_Cancel(1);
                int userInit = 0;
                args.get_IsUserInitiated(out userInit);
                string safeUrl;
                if (userInit != 0 && AppInfo.IsWhitelistedExternalUrl(uri, out safeUrl))
                {
                    try { Process.Start(safeUrl); } catch { }
                }
            }
            catch { }
        }

        private void OnNewWindowRequested(ICoreWebView2NewWindowRequestedEventArgs args)
        {
            if (args == null) return;
            try
            {
                args.put_Handled(1);
                string uri;
                if (args.get_Uri(out uri) != 0 || string.IsNullOrEmpty(uri)) return;
                if (IsAllowedInternalNavigationUri(uri))
                {
                    if (_webview != null) _webview.Navigate(uri);
                    return;
                }
                string safeUrl;
                if (AppInfo.IsWhitelistedExternalUrl(uri, out safeUrl))
                {
                    try { Process.Start(safeUrl); } catch { }
                }
            }
            catch { }
        }

        private void OnWebResourceRequested(ICoreWebView2WebResourceRequestedEventArgs args)
        {
            if (_disposed || _environment == null || _server == null || args == null) return;

            ICoreWebView2WebResourceRequest req = null;
            ICoreWebView2HttpRequestHeaders headers = null;
            IStream bodyStream = null;
            try
            {
                if (args.get_Request(out req) != 0 || req == null) return;

                string uri;
                string method;
                req.get_Uri(out uri);
                req.get_Method(out method);
                if (string.IsNullOrEmpty(uri)) return;
                if (string.IsNullOrEmpty(method)) method = "GET";

                string origin = "";
                string referer = "";
                string clientTag = "";
                long declaredLength = -1;
                if (req.get_Headers(out headers) == 0 && headers != null)
                {
                    string v;
                    if (headers.GetHeader("Origin", out v) == 0 && v != null) origin = v.Trim();
                    if (headers.GetHeader("Referer", out v) == 0 && v != null) referer = v.Trim();
                    if (headers.GetHeader("X-AISCAD-Client", out v) == 0 && v != null) clientTag = v.Trim();
                    if (headers.GetHeader("Content-Length", out v) == 0 && !string.IsNullOrEmpty(v))
                    {
                        long parsed;
                        if (long.TryParse(v.Trim(), out parsed)) declaredLength = parsed;
                    }
                    Marshal.ReleaseComObject(headers);
                    headers = null;
                }

                // 1. CORS preflight fast-path on UI thread
                if (string.Equals(method, "OPTIONS", StringComparison.OrdinalIgnoreCase))
                {
                    WriteImmediateResponse(
                        args,
                        204,
                        "text/plain; charset=utf-8",
                        null,
                        "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Max-Age: 86400");
                    return;
                }

                Uri parsedUri;
                if (!Uri.TryCreate(uri, UriKind.Absolute, out parsedUri)) return;
                string pathAndQuery = parsedUri.PathAndQuery;

                // Static fallback only when SetVirtualHostNameToFolderMapping is unavailable
                if (!_virtualHostMapped &&
                    string.Equals(parsedUri.Host, StudioServer.VirtualAppHost, StringComparison.OrdinalIgnoreCase) &&
                    !parsedUri.AbsolutePath.StartsWith("/api/", StringComparison.OrdinalIgnoreCase))
                {
                    StudioResponse staticResp = _server.ResolveStaticAsset(parsedUri.AbsolutePath);
                    ApplyStudioResponse(args, staticResp);
                    return;
                }

                // 2. Strict Origin, HTTP Method & Custom-Header guard for https://api.aiscad.local/api/*
                bool isGet = string.Equals(method, "GET", StringComparison.OrdinalIgnoreCase);
                bool isPost = string.Equals(method, "POST", StringComparison.OrdinalIgnoreCase);
                bool isReadOnlyGet = isGet && StudioServer.IsReadOnlyGetEndpoint(parsedUri.AbsolutePath);
                bool isHeartbeat = parsedUri.AbsolutePath.Equals("/api/watchdog/ping", StringComparison.OrdinalIgnoreCase);

                if (!isPost && !isReadOnlyGet)
                {
                    WriteImmediateResponse(args, 405, "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"本地宿主接口仅接受受信任的 POST 请求。\"}"), null);
                    return;
                }

                bool trustedAppSource =
                    string.Equals(origin, StudioServer.VirtualAppOrigin, StringComparison.OrdinalIgnoreCase) ||
                    (isReadOnlyGet && string.IsNullOrEmpty(origin) &&
                     (!string.IsNullOrEmpty(referer) &&
                      (referer.StartsWith(StudioServer.VirtualAppOrigin + "/", StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(referer, StudioServer.VirtualAppOrigin, StringComparison.OrdinalIgnoreCase))));
                if (!trustedAppSource)
                {
                    WriteImmediateResponse(args, 403, "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"拒绝非信任源访问本地宿主接口。\"}"), null);
                    return;
                }

                if (!isReadOnlyGet && !isHeartbeat && !string.Equals(clientTag, "1", StringComparison.Ordinal))
                {
                    WriteImmediateResponse(args, 403, "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"缺少受信任宿主客户端标识头 X-AISCAD-Client。\"}"), null);
                    return;
                }

                // 3. 256 MB body ceiling check before reading stream
                if (declaredLength > StudioServer.MaxRequestBodyBytes)
                {
                    WriteImmediateResponse(args, 413, "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"请求体积超过 256 MB 安全上限，已自动拦截以保护宿主内存。\"}"), null);
                    return;
                }

                // 4. Zero-threadpool heartbeat fast-path
                if (parsedUri.AbsolutePath.Equals("/api/watchdog/ping", StringComparison.OrdinalIgnoreCase))
                {
                    _server.TouchHeartbeat();
                    WriteImmediateResponse(args, 200, "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":true}"), null);
                    return;
                }

                // 5. Drain request body IStream on STA thread before backgrounding
                byte[] bodyBytes = null;
                if (req.get_Content(out bodyStream) == 0 && bodyStream != null)
                {
                    bool tooLarge;
                    bodyBytes = ReadComStreamBounded(bodyStream, declaredLength, StudioServer.MaxRequestBodyBytes, out tooLarge);
                    Marshal.ReleaseComObject(bodyStream);
                    bodyStream = null;
                    if (tooLarge)
                    {
                        WriteImmediateResponse(args, 413, "application/json; charset=utf-8",
                            Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"流式请求体积超过 256 MB 安全上限，已自动拦截以保护宿主内存。\"}"), null);
                        return;
                    }
                }

                Marshal.ReleaseComObject(req);
                req = null;

                // 6. Defer API work onto ThreadPool so WinForms UI thread never blocks on OpenSCAD / file I/O
                ICoreWebView2Deferral deferral;
                if (args.GetDeferral(out deferral) != 0 || deferral == null)
                {
                    StudioResponse syncResp = _server.Dispatch(method, pathAndQuery, StudioServer.VirtualAppOrigin, bodyBytes, declaredLength);
                    ApplyStudioResponse(args, syncResp);
                    return;
                }

                string capturedMethod = method;
                string capturedPath = pathAndQuery;
                string capturedAbsPath = parsedUri.AbsolutePath;
                long capturedLen = declaredLength;
                Action apiWork = delegate
                {
                    StudioResponse resp;
                    try
                    {
                        resp = _server.Dispatch(capturedMethod, capturedPath, StudioServer.VirtualAppOrigin, bodyBytes, capturedLen);
                    }
                    catch (Exception ex)
                    {
                        resp = StudioResponse.Json(500, "{\"ok\":false,\"error\":\"" + EscapeJsonString(ex.Message) + "\"}");
                    }

                    if (_disposed || _hostControl.IsDisposed || !_hostControl.IsHandleCreated)
                    {
                        return;
                    }
                    try
                    {
                        _hostControl.BeginInvoke((Action)delegate
                        {
                            try
                            {
                                if (!_disposed && _environment != null)
                                {
                                    ApplyStudioResponse(args, resp);
                                }
                            }
                            catch { }
                            finally
                            {
                                try { deferral.Complete(); } catch { }
                                try { Marshal.ReleaseComObject(deferral); } catch { }
                            }
                        });
                    }
                    catch { }
                };
                if (StudioServer.IsHeavyEndpoint(capturedAbsPath))
                {
                    System.Threading.Tasks.Task.Factory.StartNew(apiWork, System.Threading.Tasks.TaskCreationOptions.LongRunning);
                }
                else
                {
                    ThreadPool.QueueUserWorkItem(delegate { apiWork(); });
                }
            }
            catch
            {
                // leave unsettled only on fatal COM fault
            }
            finally
            {
                if (bodyStream != null) { try { Marshal.ReleaseComObject(bodyStream); } catch { } }
                if (headers != null) { try { Marshal.ReleaseComObject(headers); } catch { } }
                if (req != null) { try { Marshal.ReleaseComObject(req); } catch { } }
            }
        }

        private static byte[] ReadComStreamBounded(IStream stream, long declaredLength, long maxBytes, out bool exceededLimit)
        {
            exceededLimit = false;
            IntPtr pcbRead = Marshal.AllocCoTaskMem(4);
            try
            {
                // Exact-length zero-copy fast path when Content-Length is known
                if (declaredLength >= 0 && declaredLength <= maxBytes)
                {
                    if (declaredLength == 0) return new byte[0];
                    int targetLen = (int)declaredLength;
                    byte[] exact = new byte[targetLen];
                    int offset = 0;
                    while (offset < targetLen)
                    {
                        Marshal.WriteInt32(pcbRead, 0);
                        stream.Read(exact, targetLen - offset, pcbRead);
                        // Note: IStream.Read always writes at index 0 of the passed byte[]!
                        // Only direct-read when offset == 0; if partial read occurs, finish with temp chunk.
                        int firstRead = Marshal.ReadInt32(pcbRead);
                        if (firstRead <= 0) break;
                        offset += firstRead;
                        if (offset < targetLen)
                        {
                            byte[] chunk = new byte[Math.Min(65536, targetLen - offset)];
                            while (offset < targetLen)
                            {
                                Marshal.WriteInt32(pcbRead, 0);
                                stream.Read(chunk, Math.Min(chunk.Length, targetLen - offset), pcbRead);
                                int r = Marshal.ReadInt32(pcbRead);
                                if (r <= 0) break;
                                Buffer.BlockCopy(chunk, 0, exact, offset, r);
                                offset += r;
                            }
                        }
                        break;
                    }
                    if (offset == targetLen) return exact;
                    byte[] trimmed = new byte[offset];
                    Buffer.BlockCopy(exact, 0, trimmed, 0, offset);
                    return trimmed;
                }

                int initialCap = declaredLength > 0 ? (int)Math.Min(declaredLength, 16 * 1024 * 1024) : 4096;
                using (MemoryStream ms = new MemoryStream(initialCap))
                {
                    byte[] buffer = new byte[65536];
                    long total = 0;
                    while (true)
                    {
                        Marshal.WriteInt32(pcbRead, 0);
                        stream.Read(buffer, buffer.Length, pcbRead);
                        int read = Marshal.ReadInt32(pcbRead);
                        if (read <= 0) break;
                        total += read;
                        if (total > maxBytes)
                        {
                            exceededLimit = true;
                            return null;
                        }
                        ms.Write(buffer, 0, read);
                    }
                    return ms.Length == 0 ? new byte[0] : ms.ToArray();
                }
            }
            finally
            {
                Marshal.FreeCoTaskMem(pcbRead);
            }
        }

        private void ApplyStudioResponse(ICoreWebView2WebResourceRequestedEventArgs args, StudioResponse resp)
        {
            if (resp == null || _environment == null) return;

            if (!string.IsNullOrEmpty(resp.FilePath))
            {
                IntPtr fileStream;
                int hr = SHCreateStreamOnFileEx(resp.FilePath, STGM_READ_SHARE_DENY_NONE, 0, false, IntPtr.Zero, out fileStream);
                if (hr != 0 || fileStream == IntPtr.Zero)
                {
                    WriteImmediateResponse(args, 404, "application/json; charset=utf-8",
                        Encoding.UTF8.GetBytes("{\"ok\":false,\"error\":\"请求的文件或二进制网格缓存不存在\"}"), null);
                    return;
                }
                try
                {
                    string hdrs = BuildResponseHeaders(resp.ContentType, resp.ExtraHeaders);
                    IntPtr webResp;
                    if (_environment.CreateWebResourceResponse(fileStream, resp.StatusCode, ReasonPhrase(resp.StatusCode), hdrs, out webResp) == 0 && webResp != IntPtr.Zero)
                    {
                        args.put_Response(webResp);
                        Marshal.Release(webResp);
                    }
                }
                finally
                {
                    Marshal.Release(fileStream);
                }
                return;
            }

            WriteImmediateResponse(args, resp.StatusCode, resp.ContentType, resp.BodyBytes, resp.ExtraHeaders);
        }

        private void WriteImmediateResponse(
            ICoreWebView2WebResourceRequestedEventArgs args,
            int statusCode,
            string contentType,
            byte[] body,
            string extraHeaders)
        {
            if (_environment == null || args == null) return;
            IntPtr memStream = IntPtr.Zero;
            try
            {
                if (body != null && body.Length > 0)
                {
                    memStream = SHCreateMemStream(body, (uint)body.Length);
                }
                string hdrs = BuildResponseHeaders(contentType, extraHeaders);
                IntPtr webResp;
                if (_environment.CreateWebResourceResponse(memStream, statusCode, ReasonPhrase(statusCode), hdrs, out webResp) == 0 && webResp != IntPtr.Zero)
                {
                    args.put_Response(webResp);
                    Marshal.Release(webResp);
                }
            }
            finally
            {
                if (memStream != IntPtr.Zero) Marshal.Release(memStream);
            }
        }

        private static string BuildResponseHeaders(string contentType, string extraHeaders)
        {
            StringBuilder sb = new StringBuilder(256);
            sb.Append("Content-Type: ").Append(string.IsNullOrEmpty(contentType) ? "application/octet-stream" : contentType);
            sb.Append("\r\nCache-Control: no-store");
            sb.Append("\r\nX-Content-Type-Options: nosniff");
            sb.Append("\r\nAccess-Control-Allow-Origin: ").Append(StudioServer.VirtualAppOrigin);
            sb.Append("\r\nAccess-Control-Expose-Headers: Retry-After, X-AISCAD-Meta, X-AISCAD-Path, X-AISCAD-FileName");
            if (!string.IsNullOrEmpty(extraHeaders))
            {
                sb.Append("\r\n").Append(extraHeaders);
            }
            return sb.ToString();
        }

        private static string ReasonPhrase(int status)
        {
            switch (status)
            {
                case 200: return "OK";
                case 204: return "No Content";
                case 400: return "Bad Request";
                case 401: return "Unauthorized";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 413: return "Payload Too Large";
                case 502: return "Bad Gateway";
                case 503: return "Service Unavailable";
                default: return "Error";
            }
        }

        private void OnWebMessageReceived(ICoreWebView2WebMessageReceivedEventArgs args)
        {
            if (_disposed || _server == null || args == null) return;
            try
            {
                string src;
                if (args.get_Source(out src) != 0 || string.IsNullOrEmpty(src)) return;
                if (!src.StartsWith(StudioServer.VirtualAppOrigin + "/", StringComparison.OrdinalIgnoreCase) &&
                    !string.Equals(src, StudioServer.VirtualAppOrigin, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                string raw = null;
                args.TryGetWebMessageAsString(out raw);
                if (string.IsNullOrEmpty(raw))
                {
                    return;
                }

                // Fast-path heartbeat without JSON serializer allocation
                if (string.Equals(raw, "ping", StringComparison.Ordinal))
                {
                    _server.TouchHeartbeat();
                    return;
                }

                JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
                Dictionary<string, object> msg = js.DeserializeObject(raw) as Dictionary<string, object>;
                if (msg == null) return;

                object kindObj;
                if (!msg.TryGetValue("__aiscad", out kindObj) || kindObj == null) return;
                string kind = Convert.ToString(kindObj);

                if (string.Equals(kind, "ping", StringComparison.Ordinal))
                {
                    _server.TouchHeartbeat();
                    return;
                }

                if (string.Equals(kind, "crash-log", StringComparison.Ordinal))
                {
                    object mObj;
                    if (msg.TryGetValue("message", out mObj) && mObj != null)
                        CrashLog.AppendFrontend(Convert.ToString(mObj));
                    return;
                }

                if (string.Equals(kind, "autosave-beacon", StringComparison.Ordinal))
                {
                    object pObj;
                    string payload = msg.TryGetValue("payload", out pObj) && pObj != null ? Convert.ToString(pObj) : "";
                    if (!string.IsNullOrEmpty(payload))
                    {
                        byte[] bytes = Encoding.UTF8.GetBytes(payload);
                        ThreadPool.QueueUserWorkItem(delegate
                        {
                            try { _server.Dispatch("POST", "/api/autosave/write", StudioServer.VirtualAppOrigin, bytes, bytes.Length); }
                            catch { }
                        });
                    }
                    return;
                }

                if (string.Equals(kind, "ai-stream-abort", StringComparison.Ordinal))
                {
                    object idObj;
                    string streamId = msg.TryGetValue("streamId", out idObj) && idObj != null ? Convert.ToString(idObj) : "";
                    if (!string.IsNullOrEmpty(streamId))
                    {
                        CancellationTokenSource cts;
                        lock (_streamLock)
                        {
                            _activeStreams.TryGetValue(streamId, out cts);
                        }
                        if (cts != null)
                        {
                            try { cts.Cancel(); } catch { }
                        }
                    }
                    return;
                }

                if (string.Equals(kind, "ai-stream-start", StringComparison.Ordinal))
                {
                    object idObj, pathObj, bodyObj;
                    string streamId = msg.TryGetValue("streamId", out idObj) && idObj != null ? Convert.ToString(idObj) : "";
                    string path = msg.TryGetValue("path", out pathObj) && pathObj != null ? Convert.ToString(pathObj) : "";
                    string body = msg.TryGetValue("body", out bodyObj) && bodyObj != null ? Convert.ToString(bodyObj) : "{}";
                    if (string.IsNullOrEmpty(streamId) || string.IsNullOrEmpty(path)) return;

                    CancellationTokenSource cts = new CancellationTokenSource();
                    lock (_streamLock)
                    {
                        CancellationTokenSource prev;
                        if (_activeStreams.TryGetValue(streamId, out prev))
                        {
                            try { prev.Cancel(); } catch { }
                        }
                        _activeStreams[streamId] = cts;
                    }

                    string safeId = EscapeJsonString(streamId);
                    System.Threading.Tasks.Task.Factory.StartNew(delegate
                    {
                        bool sentStart = false;
                        MemoryStream batchBuf = new MemoryStream(8192);
                        Stopwatch batchSw = Stopwatch.StartNew();
                        Action flushBatch = delegate
                        {
                            if (batchBuf.Length == 0) return;
                            byte[] rawChunk = batchBuf.ToArray();
                            batchBuf.SetLength(0);
                            batchSw.Restart();
                            string b64 = Convert.ToBase64String(rawChunk);
                            PostJsonToWebView(
                                "{\"__aiscadStream\":\"" + safeId + "\",\"event\":\"chunk\",\"b64\":\"" + b64 + "\"}");
                        };
                        try
                        {
                            _server.StreamApi(
                                path,
                                StudioServer.VirtualAppOrigin,
                                body,
                                delegate(int status, string contentType)
                                {
                                    sentStart = true;
                                    PostJsonToWebView(
                                        "{\"__aiscadStream\":\"" + safeId + "\",\"event\":\"start\",\"status\":" + status +
                                        ",\"contentType\":\"" + EscapeJsonString(contentType ?? "text/event-stream; charset=utf-8") + "\"}");
                                },
                                delegate(byte[] chunk, int len)
                                {
                                    if (len <= 0) return;
                                    batchBuf.Write(chunk, 0, len);
                                    if (batchBuf.Length >= 16384 || batchSw.ElapsedMilliseconds >= 20)
                                    {
                                        flushBatch();
                                    }
                                },
                                cts.Token);
                            flushBatch();
                        }
                        catch (Exception ex)
                        {
                            try { flushBatch(); } catch { }
                            if (!cts.IsCancellationRequested)
                            {
                                PostJsonToWebView(
                                    "{\"__aiscadStream\":\"" + safeId + "\",\"event\":\"error\",\"started\":" +
                                    (sentStart ? "true" : "false") + ",\"message\":\"" + EscapeJsonString(ex.Message) + "\"}");
                            }
                        }
                        finally
                        {
                            try { batchBuf.Dispose(); } catch { }
                            lock (_streamLock)
                            {
                                CancellationTokenSource cur;
                                if (_activeStreams.TryGetValue(streamId, out cur) && ReferenceEquals(cur, cts))
                                    _activeStreams.Remove(streamId);
                            }
                            try { cts.Dispose(); } catch { }
                            PostJsonToWebView("{\"__aiscadStream\":\"" + safeId + "\",\"event\":\"end\"}");
                        }
                    }, System.Threading.Tasks.TaskCreationOptions.LongRunning);
                }
            }
            catch { }
        }

        public void NotifyExternalOpenFile(string fullPath)
        {
            if (string.IsNullOrEmpty(fullPath)) return;
            PostJsonToWebView("{\"__aiscadHost\":\"open-file\",\"path\":\"" + EscapeJsonString(fullPath) + "\"}");
        }

        private void PostJsonToWebView(string jsonPayload)
        {
            if (_disposed || _hostControl.IsDisposed || !_hostControl.IsHandleCreated) return;
            try
            {
                _hostControl.BeginInvoke((Action)delegate
                {
                    if (_disposed || _webview == null || _hostControl.IsDisposed) return;
                    try { _webview.PostWebMessageAsJson(jsonPayload); } catch { }
                });
            }
            catch { }
        }

        private void CancelAllActiveStreams()
        {
            List<CancellationTokenSource> list;
            lock (_streamLock)
            {
                list = new List<CancellationTokenSource>(_activeStreams.Values);
                _activeStreams.Clear();
            }
            foreach (CancellationTokenSource cts in list)
            {
                try { cts.Cancel(); } catch { }
            }
        }

        private static string EscapeJsonString(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            StringBuilder sb = new StringBuilder(s.Length + 8);
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        // 渲染进程崩溃 / 无响应 / GPU 重置 / 浏览器进程退出时分级自愈，避免白屏卡死
        private void OnProcessFailed(int kind)
        {
            if (_hostControl.IsDisposed) return;
            if (kind == 3 || kind == 4 || kind == 5) return;

            CrashLog.Append("WebView2 ProcessFailed kind=" + kind);
            CancelAllActiveStreams();

            if ((DateTime.Now - _recoverWindow).TotalSeconds > 60) { _recoverWindow = DateTime.Now; _recoverCount = 0; }
            if (++_recoverCount > 6) { _onError("WebView2 进程反复失败 (kind=" + kind + ")"); return; }

            _hostControl.BeginInvoke((Action)delegate
            {
                if (_hostControl.IsDisposed) return;
                try
                {
                    if (kind == 0)
                    {
                        if (_reinitPending) return;
                        _reinitPending = true;
                        Dispose();
                        System.Windows.Forms.Timer delayReinit = new System.Windows.Forms.Timer { Interval = 300 };
                        delayReinit.Tick += delegate
                        {
                            delayReinit.Stop();
                            delayReinit.Dispose();
                            _reinitPending = false;
                            if (!_hostControl.IsDisposed)
                                Initialize(_pendingUrl, _userDataFolder);
                        };
                        delayReinit.Start();
                    }
                    else if (kind == 6)
                    {
                        SetVisible(true);
                        UpdateBounds();
                        NotifyParentMoved();
                    }
                    else if (kind == 1 || kind == 2 || kind >= 7)
                    {
                        if (_webview != null) _webview.Navigate(_pendingUrl);
                    }
                }
                catch { }
            });
        }

        public void Reload()
        {
            CancelAllActiveStreams();
            try { if (_webview != null) _webview.Navigate(_pendingUrl); } catch { }
        }

        public void SetVisible(bool visible)
        {
            try { if (_controller != null) _controller.put_IsVisible(visible); } catch { }
        }

        private void OnNavigationCompleted(bool isSuccess, int webErrorStatus)
        {
            if (!isSuccess && webErrorStatus != 0)
            {
                CrashLog.Append("WebView2 NavigationCompleted failed: webErrorStatus=" + webErrorStatus);
            }
            if (_onReady != null) _onReady();
            UpdateBounds();
        }

        public void Dispose()
        {
            _disposed = true;
            CancelAllActiveStreams();
            try
            {
                if (_controller != null)
                {
                    _controller.Close();
                    Marshal.ReleaseComObject(_controller);
                    _controller = null;
                }
                if (_webview != null)
                {
                    Marshal.ReleaseComObject(_webview);
                    _webview = null;
                }
                if (_environment != null)
                {
                    Marshal.ReleaseComObject(_environment);
                    _environment = null;
                }
            }
            catch { }
        }

        private sealed class EnvHandler : ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler
        {
            private readonly WebView2NativeHost _owner;
            public EnvHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(int errorCode, ICoreWebView2Environment result)
            {
                _owner.OnEnvironmentCreated(errorCode, result);
                return 0;
            }
        }

        private sealed class CtrlHandler : ICoreWebView2CreateCoreWebView2ControllerCompletedHandler
        {
            private readonly WebView2NativeHost _owner;
            public CtrlHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(int errorCode, ICoreWebView2Controller result)
            {
                _owner.OnControllerCreated(errorCode, result);
                return 0;
            }
        }

        private sealed class ProcFailHandler : ICoreWebView2ProcessFailedEventHandler
        {
            private readonly WebView2NativeHost _owner;
            public ProcFailHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(ICoreWebView2 sender, ICoreWebView2ProcessFailedEventArgs args)
            {
                int kind = -1;
                try { if (args != null) args.get_ProcessFailedKind(out kind); } catch { }
                _owner.OnProcessFailed(kind);
                return 0;
            }
        }

        private sealed class NavHandler : ICoreWebView2NavigationCompletedEventHandler
        {
            private readonly WebView2NativeHost _owner;
            public NavHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(ICoreWebView2 sender, ICoreWebView2NavigationCompletedEventArgs args)
            {
                int ok = 1;
                int errStatus = 0;
                try
                {
                    if (args != null)
                    {
                        args.get_IsSuccess(out ok);
                        args.get_WebErrorStatus(out errStatus);
                    }
                }
                catch { }
                _owner.OnNavigationCompleted(ok != 0, errStatus);
                return 0;
            }
        }

        private sealed class NavStartHandler : ICoreWebView2NavigationStartingEventHandler
        {
            private readonly WebView2NativeHost _owner;
            public NavStartHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(ICoreWebView2 sender, ICoreWebView2NavigationStartingEventArgs args)
            {
                _owner.OnNavigationStarting(args);
                return 0;
            }
        }

        private sealed class NewWinHandler : ICoreWebView2NewWindowRequestedEventHandler
        {
            private readonly WebView2NativeHost _owner;
            public NewWinHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(ICoreWebView2 sender, ICoreWebView2NewWindowRequestedEventArgs args)
            {
                _owner.OnNewWindowRequested(args);
                return 0;
            }
        }

        private sealed class WebResourceHandler : ICoreWebView2WebResourceRequestedEventHandler
        {
            private readonly WebView2NativeHost _owner;
            public WebResourceHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(ICoreWebView2 sender, ICoreWebView2WebResourceRequestedEventArgs args)
            {
                _owner.OnWebResourceRequested(args);
                return 0;
            }
        }

        private sealed class WebMessageHandler : ICoreWebView2WebMessageReceivedEventHandler
        {
            private readonly WebView2NativeHost _owner;
            public WebMessageHandler(WebView2NativeHost owner) { _owner = owner; }
            public int Invoke(ICoreWebView2 sender, ICoreWebView2WebMessageReceivedEventArgs args)
            {
                _owner.OnWebMessageReceived(args);
                return 0;
            }
        }

        private sealed class ExecScriptHandler : ICoreWebView2ExecuteScriptCompletedHandler
        {
            private readonly Action<string> _cb;
            public ExecScriptHandler(Action<string> cb) { _cb = cb; }
            public int Invoke(int errorCode, string resultObjectAsJson)
            {
                if (_cb != null) _cb(errorCode == 0 ? resultObjectAsJson : null);
                return 0;
            }
        }
    }
}
