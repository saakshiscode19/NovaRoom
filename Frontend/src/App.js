import logo from './logo.svg';
import './App.css';
import { Route, BrowserRouter as Router, Routes } from 'react-router-dom';
import LandingPage from './pages/landing';
import Authentication from "./pages/authentication.jsx";
import { AuthProvider } from './context/AuthContext';
import HomeComponent from "./pages/home";
import History from "./pages/history";
import VideoMeet from "./pages/VideoMeet";
import { APP_NAME } from "./appName";

document.title = APP_NAME;

function App() {
    return (
        <div className="App">
        
            <Router>
                
                <AuthProvider>
                    <Routes>        
                        <Route path='/' element={<LandingPage />} />
                        <Route path='/auth' element={<Authentication />} /> 
                        <Route path='/home' element={<HomeComponent />} />
                        <Route path='/history' element={<History />} />
                        <Route path='/:url' element={<VideoMeet />} />
                    </Routes>
                </AuthProvider>
    
            </Router>
        </div>
    );
}

export default App;