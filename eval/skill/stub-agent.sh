#!/bin/sh
# A stand-in for the agent, to try the runner without a model, from the repo root:
#   npm run eval:skill -- --agent "sh $PWD/eval/skill/stub-agent.sh"
# The runner starts it inside the fixture copy, so give it by its absolute path.
# It answers two cases the way the Skill says and adds a slider for everything else, so a run shows passes and wrong
# choices. It ends with the result line `claude -p --output-format stream-json` ends with.
case "$EVAL_REQUEST" in
  *左右两边的内边距*) mallestudio add card.padding pair padLeft=24 padRight=24 0 64 --names 左边距,右边距 --label 边距 --section 布局 ;;
  *一键关掉*) mallestudio add card.shadowOn toggle true --label 阴影开关 --section 外观 ;;
  *) mallestudio add hero.stub slider 1 0 2 1 --label 占位 --section 布局 ;;
esac >/dev/null
echo '{"type":"result","total_cost_usd":0,"num_turns":1,"result":"stub"}'
