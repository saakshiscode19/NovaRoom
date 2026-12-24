import React, { useEffect, useRef, useState } from 'react'
import io from "socket.io-client";
import { Badge, IconButton, TextField } from '@mui/material';
import { Button } from '@mui/material';
import VideocamIcon from '@mui/icons-material/Videocam';
import VideocamOffIcon from '@mui/icons-material/VideocamOff'
import styles from "../styles/videoComponent.module.css";
import CallEndIcon from '@mui/icons-material/CallEnd'
import MicIcon from '@mui/icons-material/Mic'
import MicOffIcon from '@mui/icons-material/MicOff'
import ScreenShareIcon from '@mui/icons-material/ScreenShare';
import StopScreenShareIcon from '@mui/icons-material/StopScreenShare'
import ChatIcon from '@mui/icons-material/Chat'
import SmartToyIcon from '@mui/icons-material/SmartToy'
import { useAssistant } from '../assistant/useAssistant';
import AssistantPanel from '../assistant/AssistantPanel';
import AssistantBar from '../assistant/AssistantBar';
import server from '../environment'; // FIX #1: use the imported server URL
 
// FIX #1: use environment variable instead of hardcoded localhost
const server_url = server;
 
const pendingCandidates = {};
 
var connections = {};
 
const peerConfigConnections = {
    "iceServers": [
        { "urls": "stun:stun.l.google.com:19302" }
    ]
}
 
// The server may know relay servers too, which some networks need to connect
const loadIceServers = async () => {
    try {
        const response = await fetch(`${server_url}/api/v1/ice`, { signal: AbortSignal.timeout(6000) });
        if (response.ok) peerConfigConnections.iceServers = await response.json();
    } catch (e) {
        console.log(e); // keep the default above
    }
};
 
const addLocalTracksToPeer = (peer) => {
    if (!window.localStream) return;
 
    window.localStream.getTracks().forEach(track => {
        const senderExists = peer.getSenders().find(
            sender => sender.track && sender.track.id === track.id
        );
 
        if (!senderExists) {
            peer.addTrack(track, window.localStream);
        }
    });
};
 
export default function VideoMeetComponent() {
 
    var socketRef = useRef();
    let socketIdRef = useRef();
    let localVideoref = useRef();
 
    let [videoAvailable, setVideoAvailable] = useState(true);
    let [audioAvailable, setAudioAvailable] = useState(true);
 
    // FIX #4: initialize video/audio as booleans, not arrays
    let [video, setVideo] = useState(false);
    let [audio, setAudio] = useState(false);
 
    let [screen, setScreen] = useState();
    let [showModal, setModal] = useState(true);
    let [screenAvailable, setScreenAvailable] = useState();
    let [messages, setMessages] = useState([])
    let [message, setMessage] = useState("");
 
    // FIX #6: initialize newMessages to 0, not 3
    let [newMessages, setNewMessages] = useState(0);
 
    let [askForUsername, setAskForUsername] = useState(true);
    let [username, setUsername] = useState("");
 
    let [videos, setVideos] = useState([])
 
    const mediaReady = useRef(null);
    const cameraTrack = useRef(null);
    const screenTrack = useRef(null);
    let [assistantOpen, setAssistantOpen] = useState(false);
    const assistant = useAssistant(socketRef, audio);
 
    // Show everyone the transcript as soon as someone adds the assistant
    useEffect(() => {
        if (assistant.active) setAssistantOpen(true);
    }, [assistant.active])
 
    useEffect(() => {
        if (!mediaReady.current) mediaReady.current = getPermissions();
    }, [])
 
    const getPermissions = async () => {
        try {
            // FIX #5: use local variables to avoid stale state reads
            let isVideoAvailable = false;
            let isAudioAvailable = false;
 
            try {
                const videoPermission = await navigator.mediaDevices.getUserMedia({ video: true });
                if (videoPermission) {
                    isVideoAvailable = true;
                    setVideoAvailable(true);
                    console.log('Video permission granted');
                    videoPermission.getTracks().forEach(track => track.stop());
                }
            } catch (e) {
                isVideoAvailable = false;
                setVideoAvailable(false);
                console.log('Video permission denied');
            }
 
            try {
                const audioPermission = await navigator.mediaDevices.getUserMedia({ audio: true });
                if (audioPermission) {
                    isAudioAvailable = true;
                    setAudioAvailable(true);
                    console.log('Audio permission granted');
                    audioPermission.getTracks().forEach(track => track.stop());
                }
            } catch (e) {
                isAudioAvailable = false;
                setAudioAvailable(false);
                console.log('Audio permission denied');
            }
 
            if (navigator.mediaDevices.getDisplayMedia) {
                setScreenAvailable(true);
            } else {
                setScreenAvailable(false);
            }
 
            // FIX #5: use local variables here, not state
            const stream = isVideoAvailable || isAudioAvailable
                ? await navigator.mediaDevices.getUserMedia({
                    video: isVideoAvailable,
                    // Echo cancellation keeps the assistant's voice out of the microphone
                    audio: isAudioAvailable && { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
                })
                : new MediaStream();
 
            // Always send one audio and one video track. Muting, camera off and screen
            // sharing then only change those tracks, so the call never has to restart.
            if (!stream.getVideoTracks().length) stream.addTrack(black());
            if (!stream.getAudioTracks().length) stream.addTrack(silence());
 
            cameraTrack.current = stream.getVideoTracks()[0];
            window.localStream = stream;
            if (localVideoref.current) {
                localVideoref.current.srcObject = stream;
            }
            return { video: isVideoAvailable, audio: isAudioAvailable };
        } catch (error) {
            console.log(error);
            window.localStream = new MediaStream([black(), silence()]);
            cameraTrack.current = window.localStream.getVideoTracks()[0];
            return { video: false, audio: false };
        }
    };
 
    // Mute and camera off: switch the existing tracks off and on
    useEffect(() => {
        if (askForUsername || !window.localStream) return;
        window.localStream.getAudioTracks().forEach(track => { track.enabled = audio });
        if (cameraTrack.current) cameraTrack.current.enabled = video;
    }, [video, audio, askForUsername])
 
    // The lobby and the meeting use different <video> elements
    useEffect(() => {
        if (localVideoref.current && window.localStream) {
            localVideoref.current.srcObject = window.localStream;
        }
    }, [askForUsername])
 
    let getMedia = async () => {
        const [available] = await Promise.all([mediaReady.current, loadIceServers()]);
        setVideo(available.video);
        setAudio(available.audio);
        connectToSocketServer();
    }
 
    // Swap what others see without renegotiating the call
    const sendVideoTrack = (track) => {
        window.localStream.getVideoTracks().forEach(old => window.localStream.removeTrack(old));
        window.localStream.addTrack(track);
        localVideoref.current.srcObject = window.localStream;
 
        for (let id in connections) {
            const sender = connections[id].getSenders().find(s => s.track && s.track.kind === 'video');
            if (sender) sender.replaceTrack(track).catch(e => console.log(e));
        }
    }
 
    const startScreenShare = async () => {
        try {
            const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
            const track = stream.getVideoTracks()[0];
            screenTrack.current = track;
            track.onended = stopScreenShare; // the browser's own "Stop sharing" button
            sendVideoTrack(track);
            setScreen(true);
        } catch (e) { console.log(e) }
    }
 
    const stopScreenShare = () => {
        if (!screenTrack.current) return;
        screenTrack.current.onended = null;
        screenTrack.current.stop();
        screenTrack.current = null;
        sendVideoTrack(cameraTrack.current);
        setScreen(false);
    }
 
    let gotMessageFromServer = (fromId, message) => {
        var signal = JSON.parse(message)
 
        if (fromId !== socketIdRef.current) {
            if (signal.sdp) {
                if (!connections[fromId]) {
                    console.log("NO CONNECTION FOR", fromId);
                    return;
                }
 
                connections[fromId].setRemoteDescription(new RTCSessionDescription(signal.sdp))
                    .then(() => {
                        // FIX #2: flush pending ICE candidates right after setRemoteDescription
                        // for ALL sdp types, not just inside createAnswer
                        if (pendingCandidates[fromId]) {
                            pendingCandidates[fromId].forEach(candidate => {
                                connections[fromId]
                                    .addIceCandidate(new RTCIceCandidate(candidate))
                                    .catch(console.error);
                            });
                            delete pendingCandidates[fromId];
                        }
 
                        if (signal.sdp.type === 'offer') {
                            connections[fromId].createAnswer().then((description) => {
                                connections[fromId].setLocalDescription(description)
                                    .then(() => {
                                        socketRef.current.emit('signal', fromId, JSON.stringify({ 'sdp': connections[fromId].localDescription }))
                                    })
                                    .catch(e => console.log(e))
                            }).catch(e => console.log(e))
                        }
                    })
                    .catch(e => console.log(e))
            }
 
            if (signal.ice) {
                if (
                    connections[fromId] &&
                    connections[fromId].remoteDescription &&
                    connections[fromId].remoteDescription.type
                ) {
                    connections[fromId]
                        .addIceCandidate(new RTCIceCandidate(signal.ice))
                        .catch(console.error);
                } else {
                    if (!pendingCandidates[fromId]) {
                        pendingCandidates[fromId] = [];
                    }
                    pendingCandidates[fromId].push(signal.ice);
                }
            }
        }
    }
 
    let connectToSocketServer = () => {
        socketRef.current = io.connect(server_url)
 
        socketRef.current.on('signal', (fromId, message) => {
            gotMessageFromServer(fromId, message);
        });
 
        assistant.listen(socketRef.current);
 
        socketRef.current.on('connect', () => {
            socketRef.current.emit('join-call', window.location.href, username.trim() || "Guest")
            socketIdRef.current = socketRef.current.id
        })
 
        // After a lost connection we join again as someone new, so start the calls afresh
        socketRef.current.on('disconnect', () => {
            for (let id in connections) {
                connections[id].close();
                delete connections[id];
            }
            for (let id in pendingCandidates) delete pendingCandidates[id];
            setVideos([]);
            setMessages([]); // the server sends the chat again
        })
 
        socketRef.current.on('chat-message', addMessage)
 
        socketRef.current.on('user-left', (id) => {
            if (connections[id]) {
                connections[id].close();
                delete connections[id];
            }
            delete pendingCandidates[id];
            setVideos((videos) => videos.filter((video) => video.socketId !== id))
        })
 
        socketRef.current.on('user-joined', (id, clients) => {
            clients.forEach((socketListId) => {
                if (socketListId === socketIdRef.current) return;
                if (!connections[socketListId]) {
                    connections[socketListId] = new RTCPeerConnection(peerConfigConnections);
                }
 
                connections[socketListId].onicecandidate = function (event) {
                    if (event.candidate != null) {
                        socketRef.current.emit('signal', socketListId, JSON.stringify({ 'ice': event.candidate }))
                    }
                }
 
                connections[socketListId].ontrack = (event) => {
                    const remoteStream = event.streams[0];
 
                    // Fires once for audio and once for video, so replace rather than add twice
                    setVideos(videos => {
                        const tile = { socketId: socketListId, stream: remoteStream };
                        return videos.some(video => video.socketId === socketListId)
                            ? videos.map(video => video.socketId === socketListId ? tile : video)
                            : [...videos, tile];
                    });
                };
 
                addLocalTracksToPeer(connections[socketListId]);
            })
 
            if (id === socketIdRef.current) {
                for (let id2 in connections) {
                    if (id2 === socketIdRef.current) continue
 
                    try {
                        addLocalTracksToPeer(connections[id2]);
                    } catch (e) { }
 
                    connections[id2].createOffer().then((description) => {
                        connections[id2].setLocalDescription(description)
                            .then(() => {
                                socketRef.current.emit('signal', id2, JSON.stringify({ 'sdp': connections[id2].localDescription }))
                            })
                            .catch(e => console.log(e))
                    })
                }
            }
        })
    }
 
    let silence = () => {
        let ctx = new AudioContext()
        let oscillator = ctx.createOscillator()
        let dst = oscillator.connect(ctx.createMediaStreamDestination())
        oscillator.start()
        ctx.resume()
        return Object.assign(dst.stream.getAudioTracks()[0], { enabled: false })
    }
 
    let black = ({ width = 640, height = 480 } = {}) => {
        let canvas = Object.assign(document.createElement("canvas"), { width, height })
        canvas.getContext('2d').fillRect(0, 0, width, height)
        let stream = canvas.captureStream()
        return Object.assign(stream.getVideoTracks()[0], { enabled: false })
    }
 
    let handleVideo = () => {
        if (videoAvailable) setVideo(!video);
    }
 
    let handleAudio = () => {
        if (audioAvailable) setAudio(!audio);
    }
 
    let handleScreen = () => {
        if (screen) stopScreenShare();
        else startScreenShare();
    }
 
    let handleEndCall = () => {
        try {
            let tracks = localVideoref.current.srcObject.getTracks()
            tracks.forEach(track => track.stop())
        } catch (e) { }
        window.location.href = "/"
    }
 
    let openChat = () => {
        setModal(true);
        setNewMessages(0);
    }
 
    let closeChat = () => {
        setModal(false);
    }
 
    let handleMessage = (e) => {
        setMessage(e.target.value);
    }
 
    const addMessage = (data, sender, socketIdSender) => {
        setMessages((prevMessages) => [
            ...prevMessages,
            { sender: sender, data: data }
        ]);
        if (socketIdSender !== socketIdRef.current) {
            setNewMessages((prevNewMessages) => prevNewMessages + 1);
        }
    };
 
    let sendMessage = () => {
        if (!message.trim()) return;
        socketRef.current.emit('chat-message', message, username.trim() || "Guest")
        setMessage("");
    }
 
    let connect = () => {
        setAskForUsername(false);
        getMedia();
    }
 
    return (
        <div>
            {askForUsername === true ?
                <div>
                    <h2>Enter into Lobby</h2>
                    <TextField
                        id="outlined-basic"
                        label="Username"
                        value={username}
                        onChange={e => setUsername(e.target.value)}
                        variant="outlined"
                    />
                    <Button variant="contained" onClick={connect}>Connect</Button>
 
                    <div>
                        <video ref={localVideoref} autoPlay muted playsInline></video>
                    </div>
                </div>
                :
                <div className={styles.meetVideoContainer}>
 
                    {showModal ?
                        <div className={styles.chatRoom}>
                            <div className={styles.chatContainer}>
                                <h1>Chat</h1>
 
                                <div className={styles.chattingDisplay}>
                                    {messages.length !== 0 ? messages.map((item, index) => {
                                        return (
                                            <div style={{ marginBottom: "20px" }} key={index}>
                                                <p style={{ fontWeight: "bold" }}>{item.sender}</p>
                                                <p>{item.data}</p>
                                            </div>
                                        )
                                    }) : <p>No Messages Yet</p>}
                                </div>
 
                                <div className={styles.chattingArea}>
                                    <TextField
                                        value={message}
                                        onChange={(e) => setMessage(e.target.value)}
                                        id="outlined-basic"
                                        label="Enter Your chat"
                                        variant="outlined"
                                    />
                                    <Button variant='contained' onClick={sendMessage}>Send</Button>
                                </div>
                            </div>
                        </div>
                        : <></>}
 
                    <AssistantBar assistant={assistant} />
 
                    <AssistantPanel
                        assistant={assistant}
                        open={assistantOpen}
                        shifted={showModal}
                        onClose={() => setAssistantOpen(false)}
                    />
 
                    <div className={styles.buttonContainers}>
                        <IconButton onClick={handleVideo} style={{ color: "white" }}>
                            {(video === true) ? <VideocamIcon /> : <VideocamOffIcon />}
                        </IconButton>
                        <IconButton onClick={handleEndCall} style={{ color: "red" }}>
                            <CallEndIcon />
                        </IconButton>
                        <IconButton onClick={handleAudio} style={{ color: "white" }}>
                            {audio === true ? <MicIcon /> : <MicOffIcon />}
                        </IconButton>
 
                        {screenAvailable === true ?
                            <IconButton onClick={handleScreen} style={{ color: "white" }}>
                                {screen === true ? <StopScreenShareIcon /> : <ScreenShareIcon />}
                            </IconButton>
                            : <></>}
 
                        <IconButton
                            onClick={() => setAssistantOpen(!assistantOpen)}
                            aria-label="AI assistant"
                            style={{ color: assistant.active ? "#FF9839" : "white" }}
                        >
                            <SmartToyIcon />
                        </IconButton>
 
                        {/* FIX #7: use valid MUI Badge color ('error' instead of 'orange') */}
                        <Badge badgeContent={newMessages} max={999} color='error'>
                            <IconButton onClick={() => setModal(!showModal)} style={{ color: "white" }}>
                                <ChatIcon />
                            </IconButton>
                        </Badge>
                    </div>
 
                    <video className={styles.meetUserVideo} ref={localVideoref} autoPlay muted playsInline></video>
 
                    <div className={styles.conferenceView}>
                        {videos.map((video) => (
                            <div key={video.socketId}>
                                <video
                                    data-socket={video.socketId}
                                    ref={ref => {
                                        if (ref && video.stream && ref.srcObject !== video.stream) {
                                            ref.srcObject = video.stream;
                                        }
                                    }}
                                    autoPlay
                                    playsInline
                                >
                                </video>
                            </div>
                        ))}
                    </div>
 
                </div>
            }
        </div>
    )
}