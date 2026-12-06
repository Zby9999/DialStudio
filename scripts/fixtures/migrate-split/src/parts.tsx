export const Robot = (props: Record<string, unknown>) => <i data-robot={JSON.stringify(props)} />;
export const Lights = (props: Record<string, unknown>) => <i data-lights={JSON.stringify(props)} />;
export const Backdrop = (props: { color: string }) => <i style={{ background: props.color }} />;
