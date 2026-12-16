document.querySelector('#login').addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.currentTarget, button=form.querySelector('button'), status=document.querySelector('#login-status');
  button.disabled=true;
  try {
    const result=await fetch('/admin-api/login',{method:'POST',headers:{'Content-Type':'application/json','X-Dongne-Admin':'1'},body:JSON.stringify({password:form.elements.password.value})});
    if(!result.ok)throw Error((await result.json()).error);
    location.replace('/admin');
  } catch(error) {status.textContent=error.message;button.disabled=false;}
});
