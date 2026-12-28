import '@mantine/core/styles.css'
import './style.css'
import { MantineProvider } from '@mantine/core'
import { createRoot } from 'react-dom/client'
import { App } from './App'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  )
}
