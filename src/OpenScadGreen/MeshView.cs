using System;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Threading;
using System.Windows.Forms;

namespace OpenScadGreen
{
    internal sealed class MeshView : Control
    {
        private StlMesh _mesh;
        private Bitmap _bitmap;
        private int _request;
        private bool _dragging;
        private bool _panning;
        private Point _lastMouse;
        private CameraState _camera = new CameraState(0.75f, 0.55f, 1f, 0f, 0f, false);

        public MeshView()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = Color.FromArgb(255, 255, 229);
            TabStop = true;
        }

        [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
        public bool Orthographic
        {
            get { return _camera.Orthographic; }
            set
            {
                _camera.Orthographic = value;
                RequestRender();
            }
        }

        public void SetMesh(StlMesh mesh)
        {
            _mesh = mesh;
            _camera = new CameraState(0.75f, 0.55f, 1f, 0f, 0f, _camera.Orthographic);
            RequestRender();
        }

        public void Frame()
        {
            _camera = new CameraState(0.75f, 0.55f, 1f, 0f, 0f, _camera.Orthographic);
            RequestRender();
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            Focus();
            _lastMouse = e.Location;
            if (e.Button == MouseButtons.Left)
            {
                _dragging = true;
                Cursor = Cursors.SizeAll;
            }
            else if (e.Button == MouseButtons.Right || e.Button == MouseButtons.Middle)
            {
                _panning = true;
                Cursor = Cursors.Hand;
            }
            base.OnMouseDown(e);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            _dragging = false;
            _panning = false;
            Cursor = Cursors.Default;
            base.OnMouseUp(e);
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            int dx = e.X - _lastMouse.X;
            int dy = e.Y - _lastMouse.Y;
            _lastMouse = e.Location;
            if (_dragging)
            {
                _camera.Yaw += dx * 0.01f;
                float p = _camera.Pitch + dy * 0.01f;
                _camera.Pitch = p < -1.35f ? -1.35f : (p > 1.35f ? 1.35f : p);
                RequestRender();
            }
            else if (_panning)
            {
                _camera.PanX += dx;
                _camera.PanY += dy;
                RequestRender();
            }
            base.OnMouseMove(e);
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            float factor = e.Delta > 0 ? 1.1f : 1f / 1.1f;
            float z = _camera.Zoom * factor;
            _camera.Zoom = z < 0.15f ? 0.15f : (z > 40f ? 40f : z);
            RequestRender();
            base.OnMouseWheel(e);
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            RequestRender();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.Clear(BackColor);
            if (_bitmap != null)
            {
                e.Graphics.InterpolationMode = InterpolationMode.NearestNeighbor;
                e.Graphics.DrawImage(_bitmap, ClientRectangle);
            }
            else
            {
                DrawHint(e.Graphics);
            }
            DrawAxes(e.Graphics);
        }

        private void RequestRender()
        {
            StlMesh mesh = _mesh;
            if (mesh == null || Width < 4 || Height < 4)
            {
                ReplaceBitmap(null);
                return;
            }

            int request = Interlocked.Increment(ref _request);
            CameraState camera = _camera;
            int width = Math.Min(Width, 1400);
            int height = Math.Min(Height, 1400);
            float panScaleX = width / (float)Math.Max(Width, 1);
            float panScaleY = height / (float)Math.Max(Height, 1);
            camera.PanX *= panScaleX;
            camera.PanY *= panScaleY;

            ThreadPool.QueueUserWorkItem(_ =>
            {
                Bitmap bmp = null;
                try
                {
                    bmp = MeshRasterizer.Render(mesh, camera, width, height);
                    if (IsDisposed || request != _request)
                    {
                        bmp.Dispose();
                        return;
                    }
                    BeginInvoke((Action)(() =>
                    {
                        if (request != _request || IsDisposed)
                        {
                            bmp.Dispose();
                            return;
                        }
                        ReplaceBitmap(bmp);
                    }));
                }
                catch
                {
                    if (bmp != null) bmp.Dispose();
                }
            });
        }

        private void ReplaceBitmap(Bitmap bitmap)
        {
            Bitmap previous = _bitmap;
            _bitmap = bitmap;
            if (previous != null) previous.Dispose();
            Invalidate();
        }

        private void DrawHint(Graphics graphics)
        {
            using (Font font = new Font("Microsoft YaHei UI", 11f))
            using (SolidBrush brush = new SolidBrush(Color.FromArgb(92, 92, 68)))
            {
                string text = "按 F5 渲染预览 (OpenSCAD 轻量模式)" + Environment.NewLine + "左键旋转，右键平移，滚轮缩放";
                SizeF size = graphics.MeasureString(text, font);
                graphics.DrawString(text, font, brush, (Width - size.Width) / 2f, (Height - size.Height) / 2f);
            }
        }

        private void DrawAxes(Graphics graphics)
        {
            PointF origin = new PointF(48, Height - 48);
            DrawAxis(graphics, origin, MeshRasterizer.Rotate(new Vec3(1, 0, 0), _camera.Yaw, _camera.Pitch), Color.FromArgb(196, 64, 64), "X");
            DrawAxis(graphics, origin, MeshRasterizer.Rotate(new Vec3(0, 1, 0), _camera.Yaw, _camera.Pitch), Color.FromArgb(46, 140, 78), "Y");
            DrawAxis(graphics, origin, MeshRasterizer.Rotate(new Vec3(0, 0, 1), _camera.Yaw, _camera.Pitch), Color.FromArgb(46, 96, 186), "Z");
        }

        private static void DrawAxis(Graphics graphics, PointF origin, Vec3 direction, Color color, string label)
        {
            PointF end = new PointF(origin.X + direction.X * 28f, origin.Y - direction.Z * 28f);
            using (Pen pen = new Pen(color, 2f))
            using (SolidBrush brush = new SolidBrush(color))
            using (Font font = new Font("Microsoft YaHei UI", 8f, FontStyle.Bold))
            {
                graphics.DrawLine(pen, origin, end);
                graphics.DrawString(label, font, brush, end.X + 2, end.Y - 8);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && _bitmap != null)
            {
                _bitmap.Dispose();
                _bitmap = null;
            }
            base.Dispose(disposing);
        }
    }
}
