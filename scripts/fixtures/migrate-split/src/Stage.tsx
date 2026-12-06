import { useEffect, useRef } from "react";
import { useDialKit } from "dialkit";
import { Backdrop, Lights, Robot } from "./parts";

export function Stage() {
  const v = useDialKit(
    "Stage",
    {
      机器人位置: {
        robotX: [0, 0, 100, 1],
        robotY: [0, 0, 100, 1],
        robotSize: [40, 0, 100, 1],
      },
      球位置: {
        ballX: [0, 0, 100, 1],
        ballY: [0, 0, 100, 1],
        ballSize: [20, 0, 100, 1],
      },
      机器人颜色: {
        robotBody: { type: "color", default: "#888888" },
        robotEye: { type: "color", default: "#ff0000" },
      },
      球颜色: {
        ballFill: { type: "color", default: "#ffcc00" },
        ballRim: { type: "color", default: "#000000" },
      },
      机器人动作: {
        robotWave: [0, 0, 100, 1],
        robotSpeed: [50, 0, 100, 1],
      },
      球弹跳: {
        ballBounce: [0, 0, 100, 1],
        ballHeight: [30, 0, 100, 1],
      },
      灯光: {
        top1: [10, 0, 100, 1],
        floor1: [20, 0, 100, 1],
        top2: [11, 0, 100, 1],
        floor2: [21, 0, 100, 1],
        top3: [12, 0, 100, 1],
        floor3: [22, 0, 100, 1],
        top4: [13, 0, 100, 1],
        floor4: [23, 0, 100, 1],
        top5: [14, 0, 100, 1],
        floor5: [24, 0, 100, 1],
        top6: [15, 0, 100, 1],
        floor6: [25, 0, 100, 1],
        top7: [16, 0, 100, 1],
        floor7: [26, 0, 100, 1],
      },
      颗粒: {
        n1: [0, 0, 100, 1],
        n2: [1, 0, 100, 1],
        n3: [2, 0, 100, 1],
        n4: [3, 0, 100, 1],
        n5: [4, 0, 100, 1],
        n6: [5, 0, 100, 1],
        n7: [6, 0, 100, 1],
        n8: [7, 0, 100, 1],
        n9: [8, 0, 100, 1],
        n10: [9, 0, 100, 1],
        n11: [10, 0, 100, 1],
        n12: [11, 0, 100, 1],
        n13: [12, 0, 100, 1],
      },
      背景: {
        bgColor: { type: "color", default: "#101010" },
      },
    },
    { id: "stage" },
  );
  const ballRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ball = ballRef.current!;
    ball.style.left = `${v.球位置.ballX}px`;
    ball.style.top = `${v.球位置.ballY + v.球弹跳.ballHeight}px`;
    ball.style.width = `${v.球位置.ballSize}px`;
    ball.animate([{ translate: "0 0" }, { translate: `0 -${v.球弹跳.ballBounce}px` }], 600);
  });
  return (
    <>
      <Robot x={v.机器人位置.robotX} y={v.机器人位置.robotY} size={v.机器人位置.robotSize} body={v.机器人颜色.robotBody} eye={v.机器人颜色.robotEye} wave={v.机器人动作.robotWave} speed={v.机器人动作.robotSpeed} />
      <div ref={ballRef} style={{ background: v.球颜色.ballFill, borderColor: v.球颜色.ballRim }} />
      <Lights
        top={{ t1: v.灯光.top1, t2: v.灯光.top2, t3: v.灯光.top3, t4: v.灯光.top4, t5: v.灯光.top5, t6: v.灯光.top6, t7: v.灯光.top7 }}
        floor={{ f1: v.灯光.floor1, f2: v.灯光.floor2, f3: v.灯光.floor3, f4: v.灯光.floor4, f5: v.灯光.floor5, f6: v.灯光.floor6, f7: v.灯光.floor7 }}
      />
      <Backdrop color={v.背景.bgColor} />
    </>
  );
}
