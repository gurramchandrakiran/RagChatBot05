import { useState } from "react";
import axios from "axios";

function App() {
  const [msg, setMsg] = useState("");
  const [chat, setChat] = useState([]);
  const [yt, setYt] = useState("");

  const send = async () => {
    const res = await axios.post("http://localhost:5000/chat", { message: msg });
    setChat([...chat, { text: msg }, { text: res.data.answer }]);
    setMsg("");
  };

  const uploadPDF = async (e) => {
    const form = new FormData();
    form.append("file", e.target.files[0]);
    await axios.post("http://localhost:5000/upload-pdf", form);
    alert("PDF done");
  };

  const uploadImage = async (e) => {
    const form = new FormData();
    form.append("file", e.target.files[0]);
    await axios.post("http://localhost:5000/upload-image", form);
    alert("Image done");
  };

  const processYT = async () => {
    await axios.post("http://localhost:5000/youtube", { url: yt });
    alert("Video processed");
  };

  return (
    <div>
      <h2>Multi RAG</h2>

      <input type="file" onChange={uploadPDF} />
      <input type="file" onChange={uploadImage} />

      <input placeholder="YouTube link" onChange={(e) => setYt(e.target.value)} />
      <button onClick={processYT}>Process Video</button>

      <div>
        {chat.map((c, i) => <p key={i}>{c.text}</p>)}
      </div>

      <input value={msg} onChange={(e) => setMsg(e.target.value)} />
      <button onClick={send}>Send</button>
    </div>
  );
}

export default App;