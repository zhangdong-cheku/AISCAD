using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;

namespace OpenScadGreen
{
    internal struct Vec3
    {
        public float X;
        public float Y;
        public float Z;

        public Vec3(float x, float y, float z)
        {
            X = x;
            Y = y;
            Z = z;
        }

        public Vec3(float v) : this(v, v, v) { }

        public float LengthSquared() { return X * X + Y * Y + Z * Z; }
        public float Length() { return (float)Math.Sqrt(LengthSquared()); }

        public static Vec3 operator +(Vec3 a, Vec3 b) { return new Vec3(a.X + b.X, a.Y + b.Y, a.Z + b.Z); }
        public static Vec3 operator -(Vec3 a, Vec3 b) { return new Vec3(a.X - b.X, a.Y - b.Y, a.Z - b.Z); }
        public static Vec3 operator *(Vec3 a, float s) { return new Vec3(a.X * s, a.Y * s, a.Z * s); }

        public static Vec3 Min(Vec3 a, Vec3 b)
        {
            return new Vec3(Math.Min(a.X, b.X), Math.Min(a.Y, b.Y), Math.Min(a.Z, b.Z));
        }

        public static Vec3 Max(Vec3 a, Vec3 b)
        {
            return new Vec3(Math.Max(a.X, b.X), Math.Max(a.Y, b.Y), Math.Max(a.Z, b.Z));
        }

        public static Vec3 Cross(Vec3 a, Vec3 b)
        {
            return new Vec3(
                a.Y * b.Z - a.Z * b.Y,
                a.Z * b.X - a.X * b.Z,
                a.X * b.Y - a.Y * b.X);
        }

        public static float Dot(Vec3 a, Vec3 b)
        {
            return a.X * b.X + a.Y * b.Y + a.Z * b.Z;
        }

        public static Vec3 Normalize(Vec3 v)
        {
            float len = v.Length();
            if (len < 1e-12f) return new Vec3(0, 0, 1);
            float inv = 1.0f / len;
            return new Vec3(v.X * inv, v.Y * inv, v.Z * inv);
        }
    }

    internal sealed class StlMesh
    {
        public Vec3[] Positions { get; private set; }
        public Vec3 Min { get; private set; }
        public Vec3 Max { get; private set; }
        public Vec3 Center { get; private set; }
        public Vec3 Size { get { return Max - Min; } }
        public float Radius { get; private set; }
        public int TriangleCount { get { return Positions.Length / 3; } }

        public string SizeText
        {
            get
            {
                Vec3 size = Size;
                return string.Format(CultureInfo.InvariantCulture, "{0:0.##} × {1:0.##} × {2:0.##} mm", size.X, size.Y, size.Z);
            }
        }

        public static StlMesh Load(string path)
        {
            using (FileStream stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 65536, FileOptions.SequentialScan))
            {
                if (stream.Length < 84)
                    throw new InvalidDataException("STL 文件太小，没有几何数据。");

                byte[] header = new byte[84];
                int read = 0;
                while (read < 84)
                {
                    int n = stream.Read(header, read, 84 - read);
                    if (n <= 0) break;
                    read += n;
                }
                uint count = BitConverter.ToUInt32(header, 80);
                long binaryLength = 84L + (long)count * 50L;
                if (count > 0 && stream.Length == binaryLength)
                {
                    return ReadBinarySinglePass(stream, (int)count);
                }

                stream.Position = 0;
                return FromPositions(ReadAscii(stream));
            }
        }

        /// <summary>
        /// Single-pass chunked binary STL loader: reads 2,048 triangles (100 KB) per OS syscall directly into a
        /// pre-sized Vec3[] while computing bounding box inline (zero List resizing, zero ToArray duplicate copy).
        /// </summary>
        private static StlMesh ReadBinarySinglePass(Stream stream, int count)
        {
            Vec3[] positions = new Vec3[count * 3];
            const int chunkTris = 2048;
            byte[] buf = new byte[chunkTris * 50];

            float minX = float.PositiveInfinity, minY = float.PositiveInfinity, minZ = float.PositiveInfinity;
            float maxX = float.NegativeInfinity, maxY = float.NegativeInfinity, maxZ = float.NegativeInfinity;

            int remaining = count;
            int outIdx = 0;
            while (remaining > 0)
            {
                int batch = remaining < chunkTris ? remaining : chunkTris;
                int bytesNeeded = batch * 50;
                int filled = 0;
                while (filled < bytesNeeded)
                {
                    int n = stream.Read(buf, filled, bytesNeeded - filled);
                    if (n <= 0) throw new EndOfStreamException("STL 二进制流提前结束。");
                    filled += n;
                }

                for (int t = 0; t < batch; t++)
                {
                    int off = t * 50 + 12;
                    for (int k = 0; k < 3; k++)
                    {
                        float x = BitConverter.ToSingle(buf, off);
                        float y = BitConverter.ToSingle(buf, off + 4);
                        float z = BitConverter.ToSingle(buf, off + 8);
                        off += 12;

                        if (x < minX) minX = x;
                        if (x > maxX) maxX = x;
                        if (y < minY) minY = y;
                        if (y > maxY) maxY = y;
                        if (z < minZ) minZ = z;
                        if (z > maxZ) maxZ = z;

                        positions[outIdx++] = new Vec3(x, y, z);
                    }
                }
                remaining -= batch;
            }

            Vec3 min = new Vec3(minX, minY, minZ);
            Vec3 max = new Vec3(maxX, maxY, maxZ);
            Vec3 center = (min + max) * 0.5f;
            float radius = Math.Max((max - min).Length() * 0.5f, 0.001f);
            return new StlMesh
            {
                Positions = positions,
                Min = min,
                Max = max,
                Center = center,
                Radius = radius
            };
        }

        private static List<Vec3> ReadAscii(Stream stream)
        {
            using (StreamReader reader = new StreamReader(stream))
            {
                List<Vec3> points = new List<Vec3>();
                Vec3? first = null;
                Vec3? second = null;
                string line;
                while ((line = reader.ReadLine()) != null)
                {
                    string text = line.Trim();
                    if (!text.StartsWith("vertex", StringComparison.OrdinalIgnoreCase))
                        continue;
                    string[] parts = text.Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                    if (parts.Length < 4) continue;
                    Vec3 point = new Vec3(
                        float.Parse(parts[1], CultureInfo.InvariantCulture),
                        float.Parse(parts[2], CultureInfo.InvariantCulture),
                        float.Parse(parts[3], CultureInfo.InvariantCulture));
                    if (!first.HasValue)
                        first = point;
                    else if (!second.HasValue)
                        second = point;
                    else
                    {
                        points.Add(first.Value);
                        points.Add(second.Value);
                        points.Add(point);
                        first = null;
                        second = null;
                    }
                }
                return points;
            }
        }

        private static StlMesh FromPositions(List<Vec3> points)
        {
            if (points.Count < 3 || points.Count % 3 != 0)
                throw new InvalidDataException("模型里没有可显示的三角面。脚本可能只生成了 2D 图形。");

            Vec3 min = new Vec3(float.PositiveInfinity);
            Vec3 max = new Vec3(float.NegativeInfinity);
            for (int i = 0; i < points.Count; i++)
            {
                min = Vec3.Min(min, points[i]);
                max = Vec3.Max(max, points[i]);
            }

            Vec3 center = (min + max) * 0.5f;
            float radius = Math.Max((max - min).Length() * 0.5f, 0.001f);
            return new StlMesh
            {
                Positions = points.ToArray(),
                Min = min,
                Max = max,
                Center = center,
                Radius = radius
            };
        }
    }
}
