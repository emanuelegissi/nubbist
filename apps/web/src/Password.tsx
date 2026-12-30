import { PasswordInput } from '@mantine/core'
import { useLayoutEffect, useRef, useState } from 'react'

export function Password({
  name,
  label,
  t,
  current = false,
}: {
  name: string
  label: string
  t: (key: 'hidePassword' | 'showPassword') => string
  current?: boolean
}) {
  const ref = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const input = ref.current
    return () => {
      if (input) input.value = ''
    }
  }, [])
  const [visible, setVisible] = useState(false)
  return (
    <PasswordInput
      ref={ref}
      name={name}
      label={label}
      autoComplete={current ? 'current-password' : 'new-password'}
      data-autofocus={current || undefined}
      required
      withAsterisk={false}
      visible={visible}
      onVisibilityChange={setVisible}
      visibilityToggleFocusable
      visibilityToggleButtonProps={{ 'aria-label': t(visible ? 'hidePassword' : 'showPassword') }}
    />
  )
}
