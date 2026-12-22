# Contributing to AISCAD / 参与贡献指南

Thank you for your interest in contributing to **AISCAD**!  
感谢你参与 **AISCAD** 开源项目共建！

## Development Setup / 本地开发环境
1. **Prerequisites / 环境依赖**
   - Windows 10 (1809+) or Windows 11 (x64)
   - Node.js 20+ & npm
   - .NET Framework 4.0 SDK / compiler (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`, built into Windows)
   - Python 3.10+ (for packaging & regression scripts)
2. **Frontend Build / 构建前端**
   ```powershell
   cd studio
   npm install
   npm run typecheck
   npm run build
   ```
3. **Desktop Host Build / 编译 C# 宿主**
   ```powershell
   .\build-net4.ps1
   ```
4. **Full Build & Regression Gate / 一键构建与回归测试**
   ```powershell
   .\build.ps1 -TestTier smoke -Variant All
   ```

## Coding Guidelines / 代码规范
- Keep the main Studio entry chunk (`studio/dist/assets/index-*.js`) within the `<= 700 KiB` budget; use dynamic `import()` for heavy modals, exporters, and part libraries.
- Maintain bilingual UI support (`简体中文` & `English`) via `studio/src/cad/i18n.ts`, `studio/src/cad/uiLocaleEn.ts`, and `src/OpenScadGreen/UiText.cs`.
- All new features or bug fixes should pass `npm --prefix studio run typecheck` and `.\tests\run.ps1 -Tier smoke`.

## License / 开源协议
提交至 AISCAD 的原创代码默认遵循本项目的 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)** 许可证。  
By contributing original code to AISCAD, you agree that your contributions will be licensed under the **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**.
