import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource/bebas-neue/400.css'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/outfit'
import './index.css'
import './interactions.css'
import App from './App'
import ErrorBoundary from './components/ui/ErrorBoundary'

createRoot(document.getElementById('root')).render(<ErrorBoundary><BrowserRouter><App /></BrowserRouter></ErrorBoundary>)
