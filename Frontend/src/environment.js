// Set REACT_APP_SERVER_URL to point the app at a different backend.
const server = process.env.REACT_APP_SERVER_URL || (
    process.env.NODE_ENV === "production"
        ? window.location.origin // online, the backend also serves the website
        : "http://localhost:8000"
);
export default server;
