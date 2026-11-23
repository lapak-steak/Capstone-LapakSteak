import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import './interactions.css'
import App from './App'

createRoot(document.getElementById('root')).render(<BrowserRouter><App /></BrowserRouter>)
