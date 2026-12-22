import type { ClientSurface } from 'claude-code'

// A button on a floating card, where the app draws no Button: text that lights up under the pointer.
// It hears a press only after a moment: a card may appear right under a click meant for something else.

const ARM_MS = 700

type Props = { label: string; color: string; fill: string }
type State = { isArmed: boolean; isOver: boolean; isDown: boolean }

export default function Press({ label, color, fill }: Props, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const s = surface.state ?? { isArmed: false, isOver: false, isDown: false }
  if (!surface.state) {
    surface.setState(s)
    const stop = surface.every(ARM_MS, () => {
      stop()
      surface.setState({ ...(surface.state ?? s), isArmed: true })
    })
  }
  surface.onPointer(e => {
    const now = surface.state ?? s
    if (e.type === 'enter') surface.setState({ ...now, isOver: true })
    else if (e.type === 'leave') surface.setState({ ...now, isOver: false, isDown: false })
    else if (e.type === 'down' && e.button !== 'right') surface.setState({ ...now, isDown: now.isArmed })
    else if (e.type === 'up' && now.isDown) {
      surface.setState({ ...now, isDown: false })
      surface.post({ isPressed: true })
    }
  })
  return (
    <Box backgroundColor={s.isOver ? color : fill}>
      <Text bold color={s.isOver ? '#ffffff' : color}>{label}</Text>
    </Box>
  )
}
