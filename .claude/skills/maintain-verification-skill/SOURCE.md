来源：Lauren Tan 的 pstack，https://github.com/cursor/plugins/tree/a5539b1/pstack/skills/maintain-verification-skill（MIT，见 LICENSE）。
2026-11-12 手动安装，不在 .skill-lock.json 里，不会随 skills CLI 更新。
改动：生成的 skill 路径从 `.cursor/skills/verify-<app>/` 改为 `.agents/skills/verify-<app>/`（Pi 读 `.agents/skills`，Claude Code 用 `.claude/skills` 软链接过去）。其余未改。
