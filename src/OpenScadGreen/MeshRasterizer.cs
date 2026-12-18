using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace OpenScadGreen
{
    internal struct CameraState
    {
        public float Yaw;
        public float Pitch;
        public float Zoom;
        public float PanX;
        public float PanY;
        public bool Orthographic;

        public CameraState(float yaw, float pitch, float zoom, float panX, float panY, bool orthographic)
        {
            Yaw = yaw;
            Pitch = pitch;
            Zoom = zoom;
            PanX = panX;
            PanY = panY;
            Orthographic = orthographic;
        }
    }

    internal static class MeshRasterizer
    {
        public static Vec3 Rotate(Vec3 value, float yaw, float pitch)
        {
            float cy = (float)Math.Cos(yaw);
            float sy = (float)Math.Sin(yaw);
            float cp = (float)Math.Cos(pitch);
            float sp = (float)Math.Sin(pitch);
            float x1 = value.X * cy - value.Y * sy;
            float y1 = value.X * sy + value.Y * cy;
            float z1 = value.Z;
            return new Vec3(x1, y1 * cp - z1 * sp, y1 * sp + z1 * cp);
        }

        public static Bitmap Render(StlMesh mesh, CameraState camera, int width, int height)
        {
            width = Clamp(width, 2, 1600);
            height = Clamp(height, 2, 1600);
            int[] pixels = new int[width * height];
            float[] depth = new float[width * height];

            // Classic OpenSCAD Cornfield warm cream background (#ffffe5 -> #f6f4d5)
            int top = Color.FromArgb(255, 255, 229).ToArgb();
            int bottom = Color.FromArgb(245, 243, 210).ToArgb();
            for (int y = 0; y < height; y++)
            {
                float t = y / (float)Math.Max(height - 1, 1);
                int color = LerpColor(top, bottom, t);
                int rowStart = y * width;
                for (int x = 0; x < width; x++)
                    pixels[rowStart + x] = color;
            }

            float focal = height * 0.5f / (float)Math.Tan(Math.PI / 7.0);
            float distance = mesh.Radius * focal / (0.42f * Math.Min(width, height));
            distance = Math.Max(distance, mesh.Radius * 1.8f);
            Vec3 light = Vec3.Normalize(new Vec3(-0.35f, -0.72f, 0.6f));
            float span = Math.Max(mesh.Radius * 2.4f, 8f);
            float baseZ = mesh.Min.Z - mesh.Center.Z - mesh.Radius * 0.03f;
            int grid = Color.FromArgb(196, 196, 164).ToArgb();
            const int lines = 8;
            for (int i = 0; i <= lines; i++)
            {
                float offset = -span + span * 2f * i / lines;
                DrawWorldLine(pixels, depth, width, height, camera, focal, distance,
                    new Vec3(-span, offset, baseZ), new Vec3(span, offset, baseZ), grid);
                DrawWorldLine(pixels, depth, width, height, camera, focal, distance,
                    new Vec3(offset, -span, baseZ), new Vec3(offset, span, baseZ), grid);
            }

            Vec3[] positions = mesh.Positions;
            for (int i = 0; i < positions.Length; i += 3)
            {
                Vec3 a = positions[i] - mesh.Center;
                Vec3 b = positions[i + 1] - mesh.Center;
                Vec3 c = positions[i + 2] - mesh.Center;
                Vec3 normal = Vec3.Cross(b - a, c - a);
                if (normal.LengthSquared() < 1e-12f) continue;

                Vec3 viewNormal = Rotate(Vec3.Normalize(normal), camera.Yaw, camera.Pitch);
                float lambert = ClampF(Math.Abs(Vec3.Dot(viewNormal, light)), 0f, 1f);
                float spec = (float)Math.Pow(lambert, 16.0) * 0.22f;
                float shade = ClampF(0.36f + 0.64f * lambert + spec, 0f, 1.30f);

                // Classic OpenSCAD Cornfield golden-yellow solid & olive-green cut face
                bool facing = viewNormal.Y < 0.05f;
                int red = facing ? 245 : 157;
                int green = facing ? 210 : 203;
                int blue = facing ? 44 : 81;
                int color = Shade(red, green, blue, shade);

                Vec3 pa = Project(a, camera, focal, distance, width, height);
                Vec3 pb = Project(b, camera, focal, distance, width, height);
                Vec3 pc = Project(c, camera, focal, distance, width, height);
                if (pa.Z <= 0.05f || pb.Z <= 0.05f || pc.Z <= 0.05f) continue;

                FillTriangle(pixels, depth, width, height, pa, pb, pc, color);
            }

            Bitmap bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            BitmapData data = bitmap.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            Marshal.Copy(pixels, 0, data.Scan0, pixels.Length);
            bitmap.UnlockBits(data);
            return bitmap;
        }

        private static void DrawWorldLine(
            int[] pixels, float[] depth, int width, int height, CameraState camera,
            float focal, float distance, Vec3 start, Vec3 end, int color)
        {
            Vec3 a = Project(start, camera, focal, distance, width, height);
            Vec3 b = Project(end, camera, focal, distance, width, height);
            if (a.Z <= 0.05f || b.Z <= 0.05f) return;
            int steps = Clamp((int)Math.Max(Math.Abs(b.X - a.X), Math.Abs(b.Y - a.Y)), 1, 4000);
            for (int i = 0; i <= steps; i++)
            {
                float t = i / (float)steps;
                Plot(pixels, depth, width, height,
                    a.X + (b.X - a.X) * t,
                    a.Y + (b.Y - a.Y) * t,
                    1f / (a.Z + (b.Z - a.Z) * t),
                    color);
            }
        }

        private static Vec3 Project(Vec3 point, CameraState camera, float focal, float distance, int width, int height)
        {
            Vec3 rotated = Rotate(point, camera.Yaw, camera.Pitch);
            float depth = rotated.Y + distance;
            float scale = camera.Orthographic
                ? (0.46f * Math.Min(width, height) * camera.Zoom) / Math.Max(distance * 0.55f, 0.001f)
                : focal * camera.Zoom / Math.Max(depth, 0.05f);
            return new Vec3(
                width * 0.5f + rotated.X * scale + camera.PanX,
                height * 0.5f - rotated.Z * scale + camera.PanY,
                Math.Max(depth, 0.05f));
        }

        private static void FillTriangle(int[] pixels, float[] depth, int width, int height, Vec3 a, Vec3 b, Vec3 c, int color)
        {
            if (a.Y > b.Y) { Vec3 tmp = a; a = b; b = tmp; }
            if (b.Y > c.Y) { Vec3 tmp = b; b = c; c = tmp; }
            if (a.Y > b.Y) { Vec3 tmp = a; a = b; b = tmp; }

            int y0 = Clamp((int)Math.Ceiling(a.Y), 0, height);
            int y1 = Clamp((int)Math.Ceiling(c.Y), 0, height);
            for (int y = y0; y < y1; y++)
            {
                float fy = y + 0.5f;
                float longX = Lerp(a.Y, a.X, c.Y, c.X, fy);
                float longZ = Lerp(a.Y, a.Z, c.Y, c.Z, fy);
                float shortX, shortZ;
                if (fy < b.Y || Math.Abs(c.Y - b.Y) < 1e-4f)
                {
                    shortX = Lerp(a.Y, a.X, b.Y, b.X, fy);
                    shortZ = Lerp(a.Y, a.Z, b.Y, b.Z, fy);
                }
                else
                {
                    shortX = Lerp(b.Y, b.X, c.Y, c.X, fy);
                    shortZ = Lerp(b.Y, b.Z, c.Y, c.Z, fy);
                }

                if (longX > shortX)
                {
                    float tx = longX; longX = shortX; shortX = tx;
                    float tz = longZ; longZ = shortZ; shortZ = tz;
                }

                int xStart = Clamp((int)Math.Ceiling(longX), 0, width);
                int xEnd = Clamp((int)Math.Ceiling(shortX), 0, width);
                float span = Math.Max(shortX - longX, 1e-4f);
                for (int x = xStart; x < xEnd; x++)
                {
                    float t = (x + 0.5f - longX) / span;
                    float z = longZ + (shortZ - longZ) * t;
                    Plot(pixels, depth, width, height, x, y, 1f / z, color);
                }
            }
        }

        private static void Plot(int[] pixels, float[] depth, int width, int height, float x, float y, float inverseZ, int color)
        {
            int ix = (int)Math.Round(x);
            int iy = (int)Math.Round(y);
            if ((uint)ix >= (uint)width || (uint)iy >= (uint)height) return;
            int index = iy * width + ix;
            if (inverseZ <= depth[index]) return;
            depth[index] = inverseZ;
            pixels[index] = color;
        }

        private static float Lerp(float y0, float v0, float y1, float v1, float y)
        {
            float dy = y1 - y0;
            if (Math.Abs(dy) < 1e-5f) return v0;
            return v0 + (v1 - v0) * ((y - y0) / dy);
        }

        private static int LerpColor(int from, int to, float t)
        {
            int fr = (from >> 16) & 255;
            int fg = (from >> 8) & 255;
            int fb = from & 255;
            int tr = (to >> 16) & 255;
            int tg = (to >> 8) & 255;
            int tb = to & 255;
            return unchecked((int)0xFF000000)
                | ((int)(fr + (tr - fr) * t) << 16)
                | ((int)(fg + (tg - fg) * t) << 8)
                | (int)(fb + (tb - fb) * t);
        }

        private static int Shade(int red, int green, int blue, float amount)
        {
            return unchecked((int)0xFF000000)
                | (Clamp((int)(red * amount), 0, 255) << 16)
                | (Clamp((int)(green * amount), 0, 255) << 8)
                | Clamp((int)(blue * amount), 0, 255);
        }

        private static int Clamp(int v, int min, int max) { return v < min ? min : (v > max ? max : v); }
        private static float ClampF(float v, float min, float max) { return v < min ? min : (v > max ? max : v); }
    }
}
